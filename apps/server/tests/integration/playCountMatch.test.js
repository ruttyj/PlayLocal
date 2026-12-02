import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { finishedRoom, playWholeMatch, startServerForTest } from '../support/matchDriver.js';
import { nextPlayCountCommand } from '../support/playCountBot.js';

// Three simulated players, each an HTTP client plus a WebSocket, play PlayCount on a real server
// to the end. Every move comes from the view the server sent that player's seat.

const cleanups = [];
afterEach(async () => {
    while (cleanups.length > 0) {
        await cleanups.pop()();
    }
});

describe('a PlayCount match between three clients', () => {
    it('plays to a finished outcome from the views it is sent', async () => {
        const server = await startServerForTest(cleanups);

        const { moves, latest, players } = await playWholeMatch(cleanups, server.baseUrl, {
            gameId: 'playcount',
            options: { stockSize: 5 },
            playerCount: 3,
            chooseCommand: nextPlayCountCommand,
            maxMoves: 2000,
        });

        assert.equal(moves, 74);
        const { outcome } = latest[0].match;
        assert.equal(outcome.winners.length, 1);
        for (const update of latest) {
            assert.deepEqual(update.match.outcome, outcome);
        }

        const room = await finishedRoom(players);
        assert.equal(room.match.status, 'finished');
    });
});
