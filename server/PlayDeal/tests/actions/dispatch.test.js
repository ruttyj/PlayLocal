const { assert } = require('chai');
const PlayDealGame = require('../../src/PlayDealGame');
const { Command } = require('../../src/protocol/commands');
const { Errors } = require('../../src/protocol/errors');
const { Event } = require('../../src/protocol/events');
const { Stage } = require('../../src/protocol/stages');
const { Phase } = require('../../src/rules/phases');
const { buildTestGame } = require('../helpers/buildTestGame');
const { expectOk, expectError, eventsOfType } = require('../helpers/expectResult');
const { cardsIn, turnOf } = require('../helpers/readState');

describe('dispatch', () => {
    it('refuses anything that is not a command object', () => {
        const game = new PlayDealGame({ seed: 'test' });

        expectError(game.dispatch(null), Errors.BAD_COMMAND);
        expectError(game.dispatch('joinGame'), Errors.BAD_COMMAND);
        expectError(game.dispatch([Command.JOIN_GAME]), Errors.BAD_COMMAND);
    });

    it('refuses a command type no action handles', () => {
        const game = new PlayDealGame({ seed: 'test' });

        const result = expectError(game.dispatch({ type: 'flyAway' }), Errors.UNKNOWN_ACTION);
        assert.include(result.error.message, 'flyAway');
    });

    it('refuses every command once the game is over', () => {
        const game = buildTestGame({ deck: { CASH_1: 5 } });
        game.getStateForTests().status.stage = Stage.FINISHED;

        expectError(game.dispatch({ type: Command.DRAW_CARDS, playerId: 1 }), Errors.GAME_OVER);
        expectError(game.dispatch({ type: Command.JOIN_GAME }), Errors.GAME_OVER);
        expectError(game.dispatch({ type: 'flyAway' }), Errors.GAME_OVER);
    });

    it('a refused command changes nothing', () => {
        const game = buildTestGame({ hands: { 1: ['CASH_1'] }, drawn: true });
        const cash = game.findCardForTests('hand:1', 'CASH_1');
        const turnBefore = turnOf(game);

        expectError(game.dispatch({ type: Command.BANK_CARD, playerId: 2, cardId: cash }), Errors.NOT_YOUR_TURN);

        assert.deepEqual(cardsIn(game, 'hand:1'), [cash]);
        assert.deepEqual(cardsIn(game, 'bank:1'), []);
        assert.deepEqual(turnOf(game), turnBefore);
    });

    it('reports a phase change once, after the events of the command', () => {
        const game = buildTestGame({ deck: { CASH_1: 5 }, hands: { 1: ['CASH_2'] } });

        const result = expectOk(game.dispatch({ type: Command.DRAW_CARDS, playerId: 1 }));

        const lastEvent = result.events[result.events.length - 1];
        assert.deepEqual(lastEvent, { type: Event.PHASE_CHANGED, playerId: 1, phase: Phase.ACTION });
        assert.lengthOf(eventsOfType(result, Event.PHASE_CHANGED), 1);
    });

    it('reports no phase change when the phase stays the same', () => {
        const game = buildTestGame({ hands: { 1: ['CASH_1'] }, drawn: true });
        const cash = game.findCardForTests('hand:1', 'CASH_1');

        const result = expectOk(game.dispatch({ type: Command.BANK_CARD, playerId: 1, cardId: cash }));

        assert.lengthOf(eventsOfType(result, Event.PHASE_CHANGED), 0);
    });

    it('starts the next turn in the same dispatch that ends the turn', () => {
        const game = buildTestGame({ drawn: true });

        const result = expectOk(game.dispatch({ type: Command.END_TURN, playerId: 1 }));

        assert.deepEqual(result.events, [
            { type: Event.TURN_STARTED, playerId: 2 },
            { type: Event.PHASE_CHANGED, playerId: 2, phase: Phase.DRAW },
        ]);
        assert.deepEqual(turnOf(game), { playerId: 2, hasDrawn: false, actionsUsed: 0, wantsToEnd: false });
    });
});
