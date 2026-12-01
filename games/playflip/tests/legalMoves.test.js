import { assert } from 'chai';
import { playRandomMoves } from '@play/core/testing';
import { playFlip, ChoiceKind } from '../src/index.js';
import { startMatch, expectOk, rigRoundWithoutDeal, hit } from './helpers.js';

describe('PlayFlip: legal moves', () => {
    it('offers the turn player Hit and Stay, and nobody else anything', () => {
        const runtime = startMatch({ players: [1, 2, 3] });
        const turnPlayerId = runtime.view(1).round.turnPlayerId;
        const otherId = [1, 2, 3].find(playerId => playerId !== turnPlayerId);

        assert.deepEqual(runtime.legalMoves(turnPlayerId), [
            { command: { type: 'hit', playerId: turnPlayerId }, label: 'Hit', targets: [] },
            { command: { type: 'stay', playerId: turnPlayerId }, label: 'Stay', targets: [] },
        ]);
        assert.deepEqual(runtime.legalMoves(otherId), []);
        assert.deepEqual(runtime.legalActions(turnPlayerId), ['hit', 'stay']);
    });

    it('offers the chooser one move per option, aimed at that player\'s line, with the card as source', () => {
        const runtime = startMatch({ players: [1, 2, 3] });
        rigRoundWithoutDeal(runtime, { deck: ['TRIPLE_DRAW'] });
        expectOk(hit(runtime, 1));
        const { requestId, cardId } = runtime.view(1).choice;

        const moves = runtime.legalMoves(1);

        assert.deepEqual(moves.map(move => move.targets), [
            [{ playerId: 1, zoneId: 'line:1' }],
            [{ playerId: 2, zoneId: 'line:2' }],
            [{ playerId: 3, zoneId: 'line:3' }],
        ]);
        assert.deepEqual(moves[1], {
            command: { type: 'chooseTarget', playerId: 1, requestId, targetPlayerId: 2 },
            label: 'Triple draw',
            source: { zoneId: 'line:1', cardId },
            targets: [{ playerId: 2, zoneId: 'line:2' }],
            requestId,
        });
        assert.equal(runtime.view(1).choice.kind, ChoiceKind.TRIPLE_DRAW);
        assert.deepEqual(runtime.legalMoves(2), []);
    });

    it('every move offered in seeded matches dispatches', () => {
        for (const seed of ['a', 'b', 'c', 'd']) {
            const match = { players: [1, 2, 3, 4], seed, options: { targetScore: 60 } };
            playRandomMoves(playFlip, match, { maxCommands: 300, replayEvery: 60 });
        }
    });
});
