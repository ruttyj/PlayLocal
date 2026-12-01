import { assert } from 'chai';
import { playRandomMoves } from '@play/core/testing';
import { playDeal } from '../../src/index.js';
import { Command } from '../../src/protocol/commands.js';

// Seeded matches played by choosing among the legal moves at random. Before every command each
// player's moves are checked against dispatch's guards, and now and then each one is really
// dispatched on a replayed copy (playRandomMoves in @play/core/testing).

const SEEDS = ['a', 'b', 'c', 'd'];
const TABLES = [[1, 2], [1, 2, 3], [1, 2, 3, 4, 5]];

describe('playDeal legalMoves in random matches', function () {
    this.timeout(20000);

    it('every move offered dispatches, and the matches reach every kind of command', () => {
        const dispatched = {};
        for (const seed of SEEDS) {
            for (const players of TABLES) {
                const { typeCounts } = playRandomMoves(playDeal, { players, seed }, { maxCommands: 400, replayEvery: 100 });
                for (const [type, count] of Object.entries(typeCounts)) {
                    dispatched[type] = (dispatched[type] || 0) + count;
                }
            }
        }

        for (const type of Object.values(Command)) {
            const isLobbyCommand = type === Command.JOIN_GAME || type === Command.START_GAME;
            if (!isLobbyCommand) {
                assert.isAbove(dispatched[type] || 0, 0, `no ${type} was played`);
            }
        }
    });
});
