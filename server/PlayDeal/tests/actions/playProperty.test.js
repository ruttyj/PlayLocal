const { assert } = require('chai');
const { Command } = require('../../src/protocol/commands');
const { Errors } = require('../../src/protocol/errors');
const { Event } = require('../../src/protocol/events');
const { Stage } = require('../../src/protocol/stages');
const { collectionSet } = require('../../src/rules/collections');
const { buildTestGame } = require('../helpers/buildTestGame');
const { expectOk, expectError, eventsOfType } = require('../helpers/expectResult');
const { keysIn, turnOf } = require('../helpers/readState');

// collectionId left out plays to a new collection.
const play = (game, playerId, cardId, collectionId) => {
    return game.dispatch({ type: Command.PLAY_PROPERTY, playerId, cardId, collectionId });
};

const playFromHand = (game, key, collectionId) => {
    return play(game, 1, game.findCardForTests('hand:1', key), collectionId);
};

describe('playProperty', () => {
    // Ported from the legacy "Should be able to create a collection with two cards of the same
    // property set".
    it('makes a new collection, then adds to it, using an action each time', () => {
        const game = buildTestGame({
            hands: { 1: ['PROPERTY_GREEN_1', 'PROPERTY_GREEN_2', 'CASH_1'] },
            drawn: true,
        });
        const green1 = game.findCardForTests('hand:1', 'PROPERTY_GREEN_1');

        const result = expectOk(play(game, 1, green1));

        assert.deepEqual(result.events, [
            { type: Event.CARD_MOVED, cardId: green1, from: 'hand:1', to: 'collection:1' },
            { type: Event.ACTION_USED, playerId: 1, actionsUsed: 1 },
        ]);
        const state = game.getStateForTests();
        assert.deepEqual(state.collections.idsOf(1), [1]);
        assert.equal(collectionSet(state, 1), 'green');

        expectOk(playFromHand(game, 'PROPERTY_GREEN_2', 1));

        assert.deepEqual(keysIn(game, 'collection:1'), ['PROPERTY_GREEN_1', 'PROPERTY_GREEN_2']);
        assert.deepEqual(keysIn(game, 'hand:1'), ['CASH_1']);
        assert.equal(collectionSet(state, 1), 'green');
        assert.equal(turnOf(game).actionsUsed, 2);
    });

    it('accepts null as "new collection" too', () => {
        const game = buildTestGame({ hands: { 1: ['PROPERTY_BLUE_1'] }, drawn: true });

        expectOk(playFromHand(game, 'PROPERTY_BLUE_1', null));

        assert.deepEqual(keysIn(game, 'collection:1'), ['PROPERTY_BLUE_1']);
    });

    // Ported from the legacy "Try to add wrong color to collection".
    it('refuses a card of another set, changing nothing', () => {
        const game = buildTestGame({
            hands: { 1: ['WILD_PROPERTY_GREEN_BLUE', 'PROPERTY_GREEN_1'] },
            drawn: true,
        });
        expectOk(playFromHand(game, 'WILD_PROPERTY_GREEN_BLUE'));
        assert.equal(collectionSet(game.getStateForTests(), 1), 'blue');

        expectError(playFromHand(game, 'PROPERTY_GREEN_1', 1), Errors.CARD_DOESNT_FIT);

        assert.deepEqual(keysIn(game, 'collection:1'), ['WILD_PROPERTY_GREEN_BLUE']);
        assert.equal(collectionSet(game.getStateForTests(), 1), 'blue');
        assert.equal(turnOf(game).actionsUsed, 1);
    });

    // Ported from the legacy "A collection with a super wild card should be ambigious" and the
    // one after it.
    it('a super wild alone is ambiguous, and takes the set of the next card', () => {
        const game = buildTestGame({
            hands: { 1: ['SUPER_WILD_PROPERTY', 'PROPERTY_GREEN_1'] },
            drawn: true,
        });
        const state = game.getStateForTests();

        expectOk(playFromHand(game, 'SUPER_WILD_PROPERTY'));
        assert.equal(collectionSet(state, 1), 'ambiguous');

        expectOk(playFromHand(game, 'PROPERTY_GREEN_1', 1));
        assert.equal(collectionSet(state, 1), 'green');
    });

    it('takes a super wild into a collection of any set', () => {
        const game = buildTestGame({
            hands: { 1: ['SUPER_WILD_PROPERTY'] },
            collections: { 1: [['PROPERTY_BLUE_1']] },
            drawn: true,
        });

        expectOk(playFromHand(game, 'SUPER_WILD_PROPERTY', 1));

        assert.deepEqual(keysIn(game, 'collection:1'), ['PROPERTY_BLUE_1', 'SUPER_WILD_PROPERTY']);
        assert.equal(collectionSet(game.getStateForTests(), 1), 'blue');
    });

    it('refuses adding to a complete collection, so the card starts a new one instead', () => {
        const game = buildTestGame({
            hands: { 1: ['SUPER_WILD_PROPERTY'] },
            collections: { 1: [['PROPERTY_BLUE_1', 'PROPERTY_BLUE_2']] },
            drawn: true,
        });

        expectError(playFromHand(game, 'SUPER_WILD_PROPERTY', 1), Errors.CARD_DOESNT_FIT);
        assert.deepEqual(keysIn(game, 'collection:1'), ['PROPERTY_BLUE_1', 'PROPERTY_BLUE_2']);
        assert.equal(turnOf(game).actionsUsed, 0);

        expectOk(playFromHand(game, 'SUPER_WILD_PROPERTY'));
        assert.deepEqual(keysIn(game, 'collection:2'), ['SUPER_WILD_PROPERTY']);
    });

    it("refuses someone else's collection and one that doesn't exist", () => {
        const game = buildTestGame({
            hands: { 1: ['PROPERTY_BLUE_1'] },
            collections: { 2: [['PROPERTY_BLUE_2']] },
            drawn: true,
        });

        expectError(playFromHand(game, 'PROPERTY_BLUE_1', 1), Errors.COLLECTION_NOT_YOURS);
        expectError(playFromHand(game, 'PROPERTY_BLUE_1', 99), Errors.BAD_TARGET);
        expectError(playFromHand(game, 'PROPERTY_BLUE_1', '1'), Errors.BAD_TARGET);
        assert.deepEqual(keysIn(game, 'hand:1'), ['PROPERTY_BLUE_1']);
    });

    it('refuses cards that are not properties, or not in hand', () => {
        const game = buildTestGame({
            hands: { 1: ['CASH_1'], 2: ['PROPERTY_BLUE_1'] },
            drawn: true,
        });

        expectError(playFromHand(game, 'CASH_1'), Errors.CARD_CANT_DO_THAT);
        expectError(play(game, 1, game.findCardForTests('hand:2', 'PROPERTY_BLUE_1')), Errors.CARD_NOT_THERE);
    });

    it('needs the action phase, the turn and an action left', () => {
        const beforeDraw = buildTestGame({ hands: { 1: ['PROPERTY_BLUE_1'] } });
        expectError(playFromHand(beforeDraw, 'PROPERTY_BLUE_1'), Errors.WRONG_PHASE);

        const notTurn = buildTestGame({ hands: { 2: ['PROPERTY_BLUE_1'] }, drawn: true });
        expectError(play(notTurn, 2, notTurn.findCardForTests('hand:2', 'PROPERTY_BLUE_1')), Errors.NOT_YOUR_TURN);

        const noActions = buildTestGame({ hands: { 1: ['PROPERTY_BLUE_1'] }, drawn: true });
        noActions.getStateForTests().turn.actionsUsed = 3;
        expectError(playFromHand(noActions, 'PROPERTY_BLUE_1'), Errors.NO_ACTIONS_LEFT);
    });

    // Ported from the legacy "Try to make a full set using a super wild as the last card".
    it('completes a set with a super wild as the last card', () => {
        const game = buildTestGame({
            hands: { 1: ['SUPER_WILD_PROPERTY'] },
            collections: { 1: [['WILD_PROPERTY_GREEN_BLUE', 'PROPERTY_GREEN_1']] },
            drawn: true,
        });
        const state = game.getStateForTests();
        state.cards.get(game.findCardForTests('collection:1', 'WILD_PROPERTY_GREEN_BLUE')).activeSet = 'green';

        expectOk(playFromHand(game, 'SUPER_WILD_PROPERTY', 1));

        assert.deepEqual(keysIn(game, 'collection:1'), [
            'WILD_PROPERTY_GREEN_BLUE',
            'PROPERTY_GREEN_1',
            'SUPER_WILD_PROPERTY',
        ]);
        assert.equal(collectionSet(state, 1), 'green');
    });
});

describe('win check', () => {
    // Ported from the legacy "Attempt to end the game".
    it('three complete sets of different colours win the game', () => {
        const game = buildTestGame({
            hands: { 1: ['PROPERTY_BROWN_2'] },
            collections: {
                1: [
                    ['PROPERTY_GREEN_1', 'PROPERTY_GREEN_2', 'PROPERTY_GREEN_3'],
                    ['PROPERTY_BLUE_1', 'PROPERTY_BLUE_2'],
                    ['PROPERTY_BROWN_1'],
                ],
            },
            drawn: true,
        });

        const result = expectOk(playFromHand(game, 'PROPERTY_BROWN_2', 3));

        assert.deepEqual(eventsOfType(result, Event.GAME_WON), [{ type: Event.GAME_WON, playerId: 1 }]);
        const status = game.getStateForTests().status;
        assert.equal(status.stage, Stage.FINISHED);
        assert.equal(status.winnerId, 1);
        assert.equal(turnOf(game).playerId, 1);

        // Nothing is accepted after the game ends, not even ending the turn.
        expectError(game.dispatch({ type: Command.END_TURN, playerId: 1 }), Errors.GAME_OVER);
    });

    it('two complete sets of the same colour count once', () => {
        const game = buildTestGame({
            hands: { 1: ['PROPERTY_BROWN_2'] },
            collections: {
                1: [
                    ['PROPERTY_BLUE_1', 'PROPERTY_BLUE_2'],
                    ['WILD_PROPERTY_CYAN_BROWN', 'SUPER_WILD_PROPERTY'],
                    ['PROPERTY_BROWN_1'],
                ],
            },
            drawn: true,
        });

        const result = expectOk(playFromHand(game, 'PROPERTY_BROWN_2', 3));

        assert.deepEqual(eventsOfType(result, Event.GAME_WON), []);
        assert.equal(game.getStateForTests().status.stage, Stage.PLAYING);
    });

    it('follows the setsToWin setting', () => {
        const game = buildTestGame({
            hands: { 1: ['PROPERTY_BLUE_2'] },
            collections: { 1: [['PROPERTY_BLUE_1']] },
            settings: { setsToWin: 1 },
            drawn: true,
        });

        expectOk(playFromHand(game, 'PROPERTY_BLUE_2', 1));

        assert.equal(game.getStateForTests().status.winnerId, 1);
    });
});
