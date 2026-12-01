import { assert } from 'chai';
import { GameRuntime, defineGame, makeMove } from '../../src/index.js';
import { findBadMoves, findMovesThatFailToDispatch, playRandomMoves } from '../../src/testing/legalMoveChecks.js';
import { raceGame } from '../runtime/raceGame.js';

// A race that also offers a move its phases refuse, as a game with a legalMoves bug would.
const cheatingRace = defineGame({
    ...raceGame,
    legalMoves: (state, playerId) => {
        const moves = raceGame.legalMoves(state, playerId);
        if (moves.length > 0) {
            moves.push(makeMove({ command: { type: 'cheat', playerId } }));
        }
        return moves;
    },
});

const MATCH = { players: [1, 2], seed: 'moves' };

describe('makeMove', () => {
    it('leaves out the optional fields not given and defaults targets to []', () => {
        assert.deepEqual(makeMove({ command: { type: 'roll', playerId: 1 } }), {
            command: { type: 'roll', playerId: 1 },
            targets: [],
        });
    });

    it('keeps every field given', () => {
        const fields = {
            command: { type: 'pay', playerId: 2, requestId: 3, cardIds: [9] },
            label: 'Pay',
            source: { zoneId: 'hand:2', cardId: 9 },
            targets: [{ playerId: 1 }],
            requestId: 3,
            picks: [{ field: 'cardIds', kind: 'cards', options: [9], min: 0, max: 1 }],
        };

        assert.deepEqual(makeMove(fields), fields);
    });
});

describe('legal move checks', () => {
    it('finds nothing wrong with a game whose moves all dispatch', () => {
        const runtime = GameRuntime.create(raceGame, MATCH);

        assert.deepEqual(findBadMoves(runtime, [1, 2]), []);
        assert.deepEqual(findMovesThatFailToDispatch(raceGame, runtime, [1, 2]), []);
    });

    it('finds a move dispatch would refuse, with the refusal', () => {
        const runtime = GameRuntime.create(cheatingRace, MATCH);

        const bad = findBadMoves(runtime, [1, 2]);

        assert.lengthOf(bad, 1);
        assert.equal(bad[0].playerId, 1);
        assert.equal(bad[0].move.command.type, 'cheat');
        assert.equal(bad[0].problem.code, 'WRONG_PHASE');
        assert.lengthOf(findMovesThatFailToDispatch(cheatingRace, runtime, [1, 2]), 1);
    });

    it('finds a move for the wrong player or that isn\'t plain JSON', () => {
        const sloppyRace = defineGame({
            ...raceGame,
            legalMoves: (state, playerId) => {
                return [
                    { command: { type: 'roll', playerId: 99 }, targets: [] },
                    { command: { type: 'roll', playerId }, targets: [], label: undefined },
                ];
            },
        });

        const problems = findBadMoves(GameRuntime.create(sloppyRace, MATCH), [1]).map(entry => entry.problem);

        assert.deepEqual(problems, ['the command is for player 99, not 1', 'a move must be plain JSON']);
    });

    it('plays a seeded match to its end by legal moves alone', () => {
        const { isOver, commands, typeCounts } = playRandomMoves(raceGame, MATCH, { replayEvery: 3 });

        assert.isTrue(isOver);
        assert.isAbove(commands, 2);
        assert.deepEqual(typeCounts, { roll: commands });
    });

    it('throws when a match offers a failing move', () => {
        assert.throws(() => playRandomMoves(cheatingRace, MATCH), /legalMoves offered moves that fail/);
    });

    it('throws when nobody has a move but the match is still on', () => {
        const stuckRace = defineGame({ ...raceGame, legalMoves: () => [] });

        assert.throws(() => playRandomMoves(stuckRace, MATCH), /nobody has a move/);
    });
});
