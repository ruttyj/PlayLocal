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

    it('plays a host\'s own deck, with step cards, to a finished outcome', async () => {
        const server = await startServerForTest(cleanups);
        const deck = { ...playSkip.defaultOptions.deck, NUMBER_12: 4, PLUS_2: 20, MINUS_1: 10 };

        const { latest } = await playWholeMatch(cleanups, server.baseUrl, {
            gameId: 'playskip',
            options: { stockSize: 5, stepCards: true, deck },
            playerCount: 2,
            chooseCommand: nextPlaySkipCommand,
            maxMoves: 2000,
        });

        assert.equal(latest[0].match.outcome.winners.length, 1);
        assert.deepEqual(latest[0].match.view.definitions.MINUS_1, { tags: ['step'], step: -1 });
    });
});
