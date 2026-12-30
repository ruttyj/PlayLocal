import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { playSkip } from '@play/game-playskip';
import { finishedRoom, playWholeMatch, startServerForTest } from '../support/matchDriver.js';
import { nextPlaySkipCommand } from '../support/playSkipBot.js';

// Three simulated players, each an HTTP client plus a WebSocket, play PlaySkip on a real server
// to the end. Every move comes from the view the server sent that player's seat.

const cleanups = [];
afterEach(async () => {
    while (cleanups.length > 0) {
        await cleanups.pop()();
    }
});

describe('a PlaySkip match between three clients', () => {
    it('plays to a finished outcome from the views it is sent', async () => {
        const server = await startServerForTest(cleanups);

        const { moves, latest, players } = await playWholeMatch(cleanups, server.baseUrl, {
            gameId: 'playskip',
            options: { stockSize: 5 },
            playerCount: 3,
            chooseCommand: nextPlaySkipCommand,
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

    it('plays a host\'s own deck, with special cards they made up, to a finished outcome', async () => {
        const server = await startServerForTest(cleanups);
        const deck = { ...playSkip.defaultOptions.deck, NUMBER_12: 4, PLUS_2: 20, MINUS_1: 10, TIMES_3: 10, DIVIDE_2: 10, PLUS_OR_MINUS_2: 20, TIMES_OR_DIVIDE_2: 10 };

        const { latest } = await playWholeMatch(cleanups, server.baseUrl, {
            gameId: 'playskip',
            options: { stockSize: 5, stepCards: true, deck },
            playerCount: 2,
            chooseCommand: nextPlaySkipCommand,
            maxMoves: 2000,
        });

        assert.equal(latest[0].match.outcome.winners.length, 1);
        const { definitions } = latest[0].match.view;
        assert.deepEqual(definitions.MINUS_1, { tags: ['special'], operation: 'MINUS', amount: 1 });
        assert.deepEqual(definitions.TIMES_3, { tags: ['special'], operation: 'TIMES', amount: 3 });
        assert.deepEqual(definitions.PLUS_OR_MINUS_2, { tags: ['special'], operation: 'PLUS_OR_MINUS', amount: 2 });
        assert.deepEqual(definitions.TIMES_OR_DIVIDE_2, { tags: ['special'], operation: 'TIMES_OR_DIVIDE', amount: 2 });
    });
});
