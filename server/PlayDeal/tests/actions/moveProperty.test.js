const { assert } = require('chai');
const { Command } = require('../../src/protocol/commands');
const { Errors } = require('../../src/protocol/errors');
const { Event } = require('../../src/protocol/events');
const { Stage } = require('../../src/protocol/stages');
const { collectionSet, isComplete } = require('../../src/rules/collections');
const { buildTestGame } = require('../helpers/buildTestGame');
const { expectOk, expectError, eventsOfType } = require('../helpers/expectResult');
const { keysIn, turnOf } = require('../helpers/readState');

// collectionId left out moves to a new collection.
const move = (game, playerId, cardId, collectionId) => {
    return game.dispatch({ type: Command.MOVE_PROPERTY, playerId, cardId, collectionId });
};

describe('moveProperty', () => {
    // Ported from the legacy "Transfer from one collection to a new collection".
    it('moves the only card to a new collection and removes the empty one', () => {
        const game = buildTestGame({ collections: { 1: [['PROPERTY_GREEN_1']] }, drawn: true });
        const green = game.findCardForTests('collection:1', 'PROPERTY_GREEN_1');

        const result = expectOk(move(game, 1, green));

        assert.deepEqual(result.events, [
            { type: Event.CARD_MOVED, cardId: green, from: 'collection:1', to: 'collection:2' },
        ]);
        const state = game.getStateForTests();
        assert.deepEqual(state.collections.idsOf(1), [2]);
        assert.isFalse(state.zones.hasZone('collection:1'));
        assert.equal(turnOf(game).actionsUsed, 0);
    });

    // Ported from the legacy "Transfer from one collection to a existing collection".
    it('moves cards to an existing collection of the same set', () => {
        const game = buildTestGame({
            collections: { 1: [['PROPERTY_GREEN_1', 'PROPERTY_GREEN_2']] },
            drawn: true,
        });
        expectOk(move(game, 1, game.findCardForTests('collection:1', 'PROPERTY_GREEN_1')));

        expectOk(move(game, 1, game.findCardForTests('collection:1', 'PROPERTY_GREEN_2'), 2));

        const state = game.getStateForTests();
        assert.deepEqual(keysIn(game, 'collection:2'), ['PROPERTY_GREEN_1', 'PROPERTY_GREEN_2']);
        assert.equal(collectionSet(state, 2), 'green');
        assert.isFalse(state.collections.has(1));
    });

    it('refuses a card that does not fit the target', () => {
        const game = buildTestGame({
            collections: { 1: [['PROPERTY_GREEN_1'], ['PROPERTY_BLUE_1']] },
            drawn: true,
        });

        expectError(move(game, 1, game.findCardForTests('collection:1', 'PROPERTY_GREEN_1'), 2), Errors.CARD_DOESNT_FIT);
        assert.deepEqual(keysIn(game, 'collection:1'), ['PROPERTY_GREEN_1']);
    });

    it('refuses moving a card into a complete collection', () => {
        const game = buildTestGame({
            collections: { 1: [['PROPERTY_BLUE_1', 'PROPERTY_BLUE_2'], ['SUPER_WILD_PROPERTY']] },
            drawn: true,
        });

        expectError(move(game, 1, game.findCardForTests('collection:2', 'SUPER_WILD_PROPERTY'), 1), Errors.CARD_DOESNT_FIT);
        assert.deepEqual(keysIn(game, 'collection:2'), ['SUPER_WILD_PROPERTY']);
    });

    it('refuses moving a card onto its own collection', () => {
        const game = buildTestGame({ collections: { 1: [['PROPERTY_GREEN_1']] }, drawn: true });

        expectError(move(game, 1, game.findCardForTests('collection:1', 'PROPERTY_GREEN_1'), 1), Errors.BAD_TARGET);
    });

    it("refuses cards outside the player's collections and other players' collections", () => {
        const game = buildTestGame({
            hands: { 1: ['PROPERTY_BLUE_2'] },
            collections: { 1: [['PROPERTY_BLUE_1']], 2: [['PROPERTY_GREEN_1'], ['PROPERTY_GREEN_2']] },
            drawn: true,
        });

        expectError(move(game, 1, game.findCardForTests('hand:1', 'PROPERTY_BLUE_2')), Errors.CARD_NOT_THERE);
        expectError(move(game, 1, game.findCardForTests('collection:2', 'PROPERTY_GREEN_1'), 1), Errors.CARD_NOT_THERE);
        expectError(move(game, 1, game.findCardForTests('collection:1', 'PROPERTY_BLUE_1'), 3), Errors.COLLECTION_NOT_YOURS);
    });

    it('is free, but still needs the action phase', () => {
        const game = buildTestGame({ collections: { 1: [['PROPERTY_GREEN_1']] }, drawn: true });
        game.getStateForTests().turn.actionsUsed = 3;

        expectOk(move(game, 1, game.findCardForTests('collection:1', 'PROPERTY_GREEN_1')));

        const beforeDraw = buildTestGame({ collections: { 1: [['PROPERTY_GREEN_1']] } });
        expectError(move(beforeDraw, 1, beforeDraw.findCardForTests('collection:1', 'PROPERTY_GREEN_1')), Errors.WRONG_PHASE);
    });

    // Ported from the legacy "Break a full collection to make another".
    it('breaks a full set to start another with its super wild', () => {
        const game = buildTestGame({
            hands: { 1: ['WILD_PROPERTY_CYAN_BROWN'] },
            collections: { 1: [['PROPERTY_GREEN_1', 'PROPERTY_GREEN_2', 'SUPER_WILD_PROPERTY']] },
            drawn: true,
        });
        const state = game.getStateForTests();
        assert.isTrue(isComplete(state, 1));

        expectOk(move(game, 1, game.findCardForTests('collection:1', 'SUPER_WILD_PROPERTY')));

        assert.isFalse(isComplete(state, 1));
        assert.equal(collectionSet(state, 2), 'ambiguous');
        assert.isFalse(isComplete(state, 2));

        const brownWild = game.findCardForTests('hand:1', 'WILD_PROPERTY_CYAN_BROWN');
        expectOk(game.dispatch({ type: Command.PLAY_PROPERTY, playerId: 1, cardId: brownWild, collectionId: 2 }));

        assert.isTrue(isComplete(state, 2));
        assert.equal(collectionSet(state, 2), 'brown');
    });

    it('can win the game by completing a set', () => {
        const game = buildTestGame({
            collections: {
                1: [
                    ['PROPERTY_BLUE_1', 'PROPERTY_BLUE_2'],
                    ['PROPERTY_BROWN_1', 'PROPERTY_BROWN_2'],
                    ['PROPERTY_GREEN_1', 'PROPERTY_GREEN_2'],
                    ['SUPER_WILD_PROPERTY'],
                ],
            },
            drawn: true,
        });

        const result = expectOk(move(game, 1, game.findCardForTests('collection:4', 'SUPER_WILD_PROPERTY'), 3));

        assert.lengthOf(eventsOfType(result, Event.GAME_WON), 1);
        assert.equal(game.getStateForTests().status.stage, Stage.FINISHED);
    });
});
