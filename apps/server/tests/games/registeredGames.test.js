import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ROOM_STATUS, SERVER_MESSAGE } from '@play/protocol';
import { GameRegistry } from '../../src/games/GameRegistry.js';
import { REGISTERED_GAMES, gamesToHost } from '../../src/games/registeredGames.js';
import { FakeSocket } from '../support/fakeSockets.js';
import { createLobby, createServiceFixture, startMatch } from '../support/serviceFixture.js';

let fixture;
afterEach(async () => {
    await fixture?.close();
    fixture = null;
});

const ALL_GAMES = gamesToHost({ showExampleGames: true });

describe('GameRegistry', () => {
    it('refuses two games with one id', () => {
        assert.throws(() => new GameRegistry([REGISTERED_GAMES[0], REGISTERED_GAMES[0]]), /already registered/);
    });

    it('finds games by id, and nothing on the prototype', () => {
        const registry = new GameRegistry(ALL_GAMES);
        assert.equal(registry.get('climb').name, 'Climb');
        assert.equal(registry.get('toString'), null);
        assert.equal(registry.defaultGameId(), 'playdeal');
    });
});

describe('the example game', () => {
    it('is hosted only when showExampleGames is on', () => {
        const hiddenIds = gamesToHost({ showExampleGames: false }).map((game) => game.id);
        assert.deepEqual(hiddenIds, ['playdeal', 'playcount', 'playflip']);
        assert.deepEqual(ALL_GAMES.map((game) => game.id), [...hiddenIds, 'climb']);
    });

    it('is not listed or creatable on a server with it off', () => {
        fixture = createServiceFixture({ showExampleGames: false });
        const host = fixture.addGuest('Host', { isServerHost: true });

        const listedIds = fixture.get('gameRegistry').list().map((game) => game.id);
        assert.equal(listedIds.includes('climb'), false);
        assert.equal(fixture.run(host, 'create', null, { gameId: 'climb' }).status, 404);
    });
});

describe('every registered game', () => {
    for (const definition of ALL_GAMES) {
        it(`${definition.id} starts through the server with its fewest players`, () => {
            const lobby = createLobby({ gameId: definition.id, guestCount: definition.minPlayers - 1 });
            fixture = lobby.fixture;

            const response = startMatch(lobby);

            assert.equal(response.status, 200, JSON.stringify(response.body));
            assert.equal(response.body.room.status, ROOM_STATUS.PLAYING);
            const view = fixture.get('matchService').viewFor(response.body.room.match.id, 1);
            assert.ok(view.legalActions.length > 0);
        });
    }
});

describe('PlayDeal through the server', () => {
    it('plays a draw, hiding the drawn cards from the other seat', () => {
        const lobby = createLobby({ gameId: 'playdeal' });
        fixture = lobby.fixture;
        const guestSocket = new FakeSocket(lobby.guests[0]);
        fixture.get('roomChannels').subscribe(guestSocket, lobby.roomId, { epoch: null, lastSeq: null });
        startMatch(lobby);

        const response = fixture.run(lobby.host, 'command', lobby.roomId, { command: { type: 'drawCards' } });

        assert.equal(response.status, 200, JSON.stringify(response.body));
        const { match } = guestSocket.lastOfType(SERVER_MESSAGE.MATCH);
        const draws = match.events.filter((event) => event.type === 'cardMoved' && event.to === 'hand:1');
        assert.equal(draws.length, 2);
        assert.ok(draws.every((event) => event.cardId === null));
    });
});
