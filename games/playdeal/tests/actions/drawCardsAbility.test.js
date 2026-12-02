import { assert } from 'chai';
import { Command } from '../../src/protocol/commands.js';
import { Phase, currentPhase } from '../../src/rules/phases.js';
import { buildTestGame } from '../helpers/buildTestGame.js';
import { expectOk } from '../helpers/expectResult.js';
import { keysIn, turnOf } from '../helpers/readState.js';

// The DRAW_CARDS action card, played with playAction (not the drawCards command that opens a
// turn).
describe('playAction: drawCards ability', () => {
    const playDrawCards = (game) => {
        const cardId = game.findCardForTests('hand:1', 'DRAW_CARDS');
        return game.dispatch({ type: Command.PLAY_ACTION, playerId: 1, cardId });
    };

    it('draws 2 more cards from the top of the deck and uses an action', () => {
        const game = buildTestGame({
            deck: { CASH_1: 1, CASH_2: 1, CASH_3: 1 },
            hands: { 1: ['DRAW_CARDS'] },
            drawn: true,
        });

        expectOk(playDrawCards(game));

        assert.deepEqual(keysIn(game, 'hand:1'), ['CASH_3', 'CASH_2']);
        assert.deepEqual(keysIn(game, 'deck'), ['CASH_1']);
        assert.deepEqual(keysIn(game, 'active'), ['DRAW_CARDS']);
        assert.equal(turnOf(game).actionsUsed, 1);
        assert.equal(currentPhase(game.getStateForTests()), Phase.ACTION);
    });

    it('sends the previous play from the active pile to the discard pile', () => {
        const game = buildTestGame({
            deck: { CASH_1: 2, CASH_2: 2 },
            hands: { 1: ['DRAW_CARDS', 'DRAW_CARDS'] },
            drawn: true,
        });
        const firstId = game.findCardForTests('hand:1', 'DRAW_CARDS');
        expectOk(playDrawCards(game));

        const result = expectOk(playDrawCards(game));

        assert.deepEqual(keysIn(game, 'active'), ['DRAW_CARDS']);
        assert.deepEqual(keysIn(game, 'discard'), ['DRAW_CARDS']);
        assert.deepInclude(result.events[0], { cardId: firstId, from: 'active', to: 'discard' });
    });
});
