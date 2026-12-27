import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { playSkip } from '@play/game-playskip';
import { nextPlaySkipCommand } from '../support/playSkipBot.js';
import { createLobby, startMatch } from '../support/serviceFixture.js';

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
