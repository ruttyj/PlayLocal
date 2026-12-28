import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { LIMITS } from '@play/protocol';
import { playSkip } from '@play/game-playskip';
import { nextPlaySkipCommand } from '../support/playSkipBot.js';
import { createLobby, createServiceFixture, startMatch } from '../support/serviceFixture.js';

// PlaySkip rooms and matches stored before the +1 took the place of the wild. Each test puts such
// options in the database where today's would be.

const { PLUS_1, ...withoutPlusOnes } = playSkip.defaultOptions.deck;
const OPTIONS = { ...playSkip.defaultOptions, stockSize: 5, stepCards: true, deck: { ...withoutPlusOnes, PLUS_1: 30 } };
const OLD_OPTIONS = { ...OPTIONS, deck: { ...withoutPlusOnes, WILD: 30 } };

let fixture;
afterEach(async () => {
    await fixture?.close();
    fixture = null;
});

describe('a PlaySkip room stored with wilds', () => {
    const useOldRoom = () => {
        const lobby = createLobby({ gameId: 'playskip' });
        fixture = lobby.fixture;
        fixture.repositories.rooms.update({ id: lobby.roomId }, { options: OLD_OPTIONS });
        return lobby;
    };

    it('still takes changes to its other options', () => {
        const { host, roomId } = useOldRoom();
        const response = fixture.run(host, 'setOptions', roomId, { options: { handSize: 6 } });
        assert.equal(response.status, 200, JSON.stringify(response.body));
    });

    it('starts a match with +1s instead', () => {
        const lobby = useOldRoom();
        startMatch(lobby);
        const { id: matchId } = fixture.repositories.matches.findActiveForRoom(lobby.roomId);
        const { definitions } = fixture.get('matchService').viewFor(matchId, 1).view;
        assert.deepEqual(definitions.PLUS_1, { tags: ['special'], operation: 'PLUS', amount: 1 });
        assert.equal(definitions.WILD, undefined);
    });
});

describe('a PlaySkip match stored with wilds', () => {
    const viewsOf = (matchId) => [1, 2].map((seat) => fixture.get('matchService').viewFor(matchId, seat));

    /** The bot plays `count` moves, each for the seat on turn. */
    const playMoves = ({ host, guests, roomId }, matchId, count) => {
        for (let move = 0; move < count; move += 1) {
            const views = viewsOf(matchId);
            const seat = views[0].view.turn.playerId;
            const command = nextPlaySkipCommand(views[seat - 1]);
            const response = fixture.run([host, ...guests][seat - 1], 'command', roomId, { command });
            assert.equal(response.status, 200, JSON.stringify(response.body));
        }
    };

    const useMatch = (snapshotEvery) => {
        const lobby = createLobby({ gameId: 'playskip', options: OPTIONS, configOverrides: { snapshotEvery } });
        fixture = lobby.fixture;
        startMatch(lobby);
        const { id: matchId } = fixture.repositories.matches.findActiveForRoom(lobby.roomId);
        playMoves(lobby, matchId, 25);
        fixture.repositories.matches.update({ id: matchId }, { options: OLD_OPTIONS });
        return { ...lobby, matchId };
    };

    it('is rebuilt from its commands to the same views', () => {
        const { matchId } = useMatch(1000);
        const before = viewsOf(matchId);

        fixture.get('matchService').forgetLiveMatches();

        assert.deepEqual(viewsOf(matchId), before);
    });

    it('is rebuilt from a snapshot to the same views', () => {
        const { matchId } = useMatch(10);
        const { matchSnapshots } = fixture.repositories;
        const { seq, state } = matchSnapshots.findLatest(matchId);
        matchSnapshots.update({ matchId, seq }, { state: { ...state, options: OLD_OPTIONS } });
        const before = viewsOf(matchId);

        fixture.get('matchService').forgetLiveMatches();

        assert.deepEqual(viewsOf(matchId), before);
    });
});

describe('a PlaySkip deck saved with wilds', () => {
    // As saved before the +1 and the Swap cards came.
    const OLD_DECK = { stepCards: true, deck: { ...withoutPlusOnes, WILD: 18, PLUS_3: 3, TIMES_2: 6 } };
    const NEW_DECK = { stepCards: true, deck: { ...playSkip.defaultOptions.deck, SWAP: 4 } };
    const decksOf = (player) => {
        return fixture.get('presetService').list(player.playerId, 'playskip').map(({ name, options }) => ({ name, options }));
    };
    const saveOldDeck = (player, name, options = OLD_DECK) => {
        fixture.repositories.presets.insert({ id: `${player.playerId}-${name}`, playerId: player.playerId, gameId: 'playskip', name, options });
    };

    it('is still listed after another deck is saved, changed and deleted, and can be played', () => {
        fixture = createServiceFixture();
        const presets = fixture.get('presetService');
        const host = fixture.addGuest('Jordan', { isServerHost: true });
        saveOldDeck(host, 'Old');

        presets.create(host.playerId, 'playskip', { name: 'New', options: NEW_DECK });
        assert.deepEqual(decksOf(host), [{ name: 'New', options: NEW_DECK }, { name: 'Old', options: OLD_DECK }]);
        const { id } = presets.list(host.playerId, 'playskip').find((preset) => preset.name === 'New');
        presets.update(host.playerId, 'playskip', id, { options: { stepCards: false } });
        presets.remove(host.playerId, 'playskip', id);
        assert.deepEqual(decksOf(host), [{ name: 'Old', options: OLD_DECK }]);

        const room = fixture.run(host, 'create', null, { gameId: 'playskip', options: OLD_DECK });
        assert.equal(room.status, 200, JSON.stringify(room.body));
    });

    it('goes to a new guest of the same name, the last one\'s version of it, up to the limit', () => {
        fixture = createServiceFixture();
        const first = fixture.addGuest('Jordan');
        saveOldDeck(first, 'Same');
        for (let number = 1; number <= LIMITS.MAX_PRESETS_PER_GAME; number += 1) {
            saveOldDeck(first, `Old ${number}`);
        }
        fixture.advance(1000);
        const second = fixture.addGuest('Jordan');
        saveOldDeck(second, 'Same', NEW_DECK);

        const third = fixture.addGuest('Jordan');
        fixture.get('presetService').copyFromNamesakes({ id: third.playerId, displayName: 'Jordan' });

        const decks = decksOf(third);
        assert.equal(decks.length, LIMITS.MAX_PRESETS_PER_GAME);
        assert.deepEqual(decks.find((deck) => deck.name === 'Same').options, NEW_DECK);
        assert.deepEqual(decks.find((deck) => deck.name === 'Old 1').options, OLD_DECK);
        assert.equal(decksOf(first).length, LIMITS.MAX_PRESETS_PER_GAME + 1);
    });
});
