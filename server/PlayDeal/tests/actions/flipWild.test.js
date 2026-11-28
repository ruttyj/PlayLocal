const { assert } = require('chai');
const { Command } = require('../../src/protocol/commands');
const { Errors } = require('../../src/protocol/errors');
const { Event } = require('../../src/protocol/events');
const { collectionSet } = require('../../src/rules/collections');
const { buildTestGame } = require('../helpers/buildTestGame');
const { expectOk, expectError } = require('../helpers/expectResult');
const { turnOf } = require('../helpers/readState');

const flip = (game, playerId, cardId) => {
    return game.dispatch({ type: Command.FLIP_WILD, playerId, cardId });
};

const activeSetOf = (game, cardId) => {
    return game.getStateForTests().cards.get(cardId).activeSet;
};

describe('flipWild', () => {
    // Ported from the legacy "Should toggle wild card".
    it('flips a wild in hand through its sets and back, without using an action', () => {
        const game = buildTestGame({ hands: { 1: ['WILD_PROPERTY_GREEN_BLUE'] }, drawn: true });
        const wild = game.findCardForTests('hand:1', 'WILD_PROPERTY_GREEN_BLUE');
        assert.equal(activeSetOf(game, wild), 'blue');

        const result = expectOk(flip(game, 1, wild));

        assert.deepEqual(result.events, [{ type: Event.WILD_FLIPPED, cardId: wild, activeSet: 'green' }]);
        assert.equal(activeSetOf(game, wild), 'green');

        expectOk(flip(game, 1, wild));
        assert.equal(activeSetOf(game, wild), 'blue');
        assert.equal(turnOf(game).actionsUsed, 0);
    });

    // Ported from the legacy "Should not toggle super wild card".
    it('refuses the super wild', () => {
        const game = buildTestGame({
            hands: { 1: ['SUPER_WILD_PROPERTY'] },
            collections: { 1: [['SUPER_WILD_PROPERTY']] },
            drawn: true,
        });

        expectError(flip(game, 1, game.findCardForTests('hand:1', 'SUPER_WILD_PROPERTY')), Errors.CARD_CANT_DO_THAT);
        expectError(flip(game, 1, game.findCardForTests('collection:1', 'SUPER_WILD_PROPERTY')), Errors.CARD_CANT_DO_THAT);
        assert.equal(collectionSet(game.getStateForTests(), 1), 'ambiguous');
    });

    // Ported from the legacy "Switch the set of a Collection containging 1 card should work".
    it('flips a wild alone in a collection, and the collection follows', () => {
        const game = buildTestGame({ collections: { 1: [['WILD_PROPERTY_GREEN_BLUE']] }, drawn: true });
        const wild = game.findCardForTests('collection:1', 'WILD_PROPERTY_GREEN_BLUE');

        expectOk(flip(game, 1, wild));

        assert.equal(activeSetOf(game, wild), 'green');
        assert.equal(collectionSet(game.getStateForTests(), 1), 'green');
    });

    // Ported from the legacy "Switch the set of a Collection containging 2 cards". A super wild
    // sharing the collection blocks the flip too.
    it('refuses a wild that shares its collection', () => {
        const game = buildTestGame({
            collections: { 1: [['WILD_PROPERTY_GREEN_BLUE', 'PROPERTY_BLUE_1'], ['WILD_PROPERTY_CYAN_BROWN', 'SUPER_WILD_PROPERTY']] },
            drawn: true,
        });
        const greenBlue = game.findCardForTests('collection:1', 'WILD_PROPERTY_GREEN_BLUE');
        const cyanBrown = game.findCardForTests('collection:2', 'WILD_PROPERTY_CYAN_BROWN');

        expectError(flip(game, 1, greenBlue), Errors.CARD_CANT_DO_THAT);
        expectError(flip(game, 1, cyanBrown), Errors.CARD_CANT_DO_THAT);
        assert.equal(collectionSet(game.getStateForTests(), 1), 'blue');
        assert.equal(collectionSet(game.getStateForTests(), 2), 'brown');
    });

    it('refuses cards that are not wild', () => {
        const game = buildTestGame({ hands: { 1: ['PROPERTY_BLUE_1'] }, drawn: true });

        expectError(flip(game, 1, game.findCardForTests('hand:1', 'PROPERTY_BLUE_1')), Errors.CARD_CANT_DO_THAT);
    });

    it("refuses cards outside the player's hand and collections", () => {
        const game = buildTestGame({
            hands: { 2: ['WILD_PROPERTY_GREEN_BLUE'] },
            collections: { 2: [['WILD_PROPERTY_CYAN_BROWN']] },
            banks: { 1: ['CASH_1'] },
            drawn: true,
        });

        expectError(flip(game, 1, game.findCardForTests('hand:2', 'WILD_PROPERTY_GREEN_BLUE')), Errors.CARD_NOT_THERE);
        expectError(flip(game, 1, game.findCardForTests('collection:1', 'WILD_PROPERTY_CYAN_BROWN')), Errors.CARD_NOT_THERE);
        expectError(flip(game, 1, game.findCardForTests('bank:1', 'CASH_1')), Errors.CARD_NOT_THERE);
    });

    it('needs the turn and the action phase', () => {
        const notTurn = buildTestGame({ hands: { 2: ['WILD_PROPERTY_GREEN_BLUE'] }, drawn: true });
        expectError(flip(notTurn, 2, notTurn.findCardForTests('hand:2', 'WILD_PROPERTY_GREEN_BLUE')), Errors.NOT_YOUR_TURN);

        const beforeDraw = buildTestGame({ hands: { 1: ['WILD_PROPERTY_GREEN_BLUE'] } });
        expectError(flip(beforeDraw, 1, beforeDraw.findCardForTests('hand:1', 'WILD_PROPERTY_GREEN_BLUE')), Errors.WRONG_PHASE);
    });
});
