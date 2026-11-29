import { assert } from 'chai';
import { Command } from '../../src/protocol/commands.js';
import { Errors } from '../../src/protocol/errors.js';
import { Event } from '../../src/protocol/events.js';
import { Phase, currentPhase } from '../../src/rules/phases.js';
import { buildTestGame } from '../helpers/buildTestGame.js';
import { expectOk, expectError } from '../helpers/expectResult.js';
import { keysIn, turnOf } from '../helpers/readState.js';

const bank = (game, playerId, cardId) => {
    return game.dispatch({ type: Command.BANK_CARD, playerId, cardId });
};

describe('bankCard', () => {
    it('moves the card from hand to bank and uses an action', () => {
        const game = buildTestGame({ hands: { 1: ['CASH_5'] }, drawn: true });
        const cash = game.findCardForTests('hand:1', 'CASH_5');

        const result = expectOk(bank(game, 1, cash));

        assert.deepEqual(result.events, [
            { type: Event.CARD_MOVED, cardId: cash, from: 'hand:1', to: 'bank:1' },
            { type: Event.ACTION_USED, playerId: 1, actionsUsed: 1 },
        ]);
        assert.deepEqual(keysIn(game, 'hand:1'), []);
        assert.deepEqual(keysIn(game, 'bank:1'), ['CASH_5']);
    });

    it('banks action cards too', () => {
        const game = buildTestGame({ hands: { 1: ['BLOCK_PARTY'] }, drawn: true });

        expectOk(bank(game, 1, game.findCardForTests('hand:1', 'BLOCK_PARTY')));

        assert.deepEqual(keysIn(game, 'bank:1'), ['BLOCK_PARTY']);
    });

    // Ported from the legacy "Place card in bank from hand". The turn no longer ends on its own
    // after the third action (D1): it stays in the action phase until endTurn.
    it('allows 3 actions, then refuses a fourth', () => {
        const game = buildTestGame({ hands: { 1: ['CASH_1', 'CASH_2', 'CASH_3', 'CASH_4'] }, drawn: true });

        for (const key of ['CASH_2', 'CASH_1', 'CASH_4']) {
            expectOk(bank(game, 1, game.findCardForTests('hand:1', key)));
        }
        assert.deepEqual(keysIn(game, 'bank:1'), ['CASH_2', 'CASH_1', 'CASH_4']);
        assert.equal(turnOf(game).actionsUsed, 3);

        expectError(bank(game, 1, game.findCardForTests('hand:1', 'CASH_3')), Errors.NO_ACTIONS_LEFT);
        assert.deepEqual(keysIn(game, 'hand:1'), ['CASH_3']);
        assert.equal(turnOf(game).actionsUsed, 3);
        assert.equal(turnOf(game).playerId, 1);
        assert.equal(currentPhase(game.getStateForTests()), Phase.ACTION);
    });

    it('is refused before drawing', () => {
        const game = buildTestGame({ hands: { 1: ['CASH_1'] } });

        expectError(bank(game, 1, game.findCardForTests('hand:1', 'CASH_1')), Errors.WRONG_PHASE);
    });

    it("is refused on someone else's turn", () => {
        const game = buildTestGame({ hands: { 2: ['CASH_1'] }, drawn: true });

        expectError(bank(game, 2, game.findCardForTests('hand:2', 'CASH_1')), Errors.NOT_YOUR_TURN);
    });

    it('is refused for a card not in your hand', () => {
        const game = buildTestGame({ hands: { 2: ['CASH_1'] }, drawn: true });

        expectError(bank(game, 1, game.findCardForTests('hand:2', 'CASH_1')), Errors.CARD_NOT_THERE);
        expectError(bank(game, 1, 999), Errors.CARD_NOT_THERE);
    });

    it('is refused for property cards', () => {
        const game = buildTestGame({ hands: { 1: ['PROPERTY_BLUE_1'] }, drawn: true });

        expectError(bank(game, 1, game.findCardForTests('hand:1', 'PROPERTY_BLUE_1')), Errors.CARD_CANT_DO_THAT);
        assert.deepEqual(keysIn(game, 'hand:1'), ['PROPERTY_BLUE_1']);
    });
});
