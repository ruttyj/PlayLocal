const { assert } = require('chai');
const { AMBIGUOUS_SET } = require('../../src/cards/definitions');
const {
    collectionSet,
    isComplete,
    cardFits,
    completeSetCodes,
} = require('../../src/rules/collections');
const { buildTestGame } = require('../helpers/buildTestGame');

// Collection 1 of player 1 in a game built from these key lists.
const gameWithCollections = (keyLists) => {
    return buildTestGame({ collections: { 1: keyLists } });
};

describe('collection rules', () => {
    describe('collectionSet', () => {
        it('is the set of the first card with a definite set', () => {
            const game = gameWithCollections([['SUPER_WILD_PROPERTY', 'PROPERTY_GREEN_1']]);

            assert.equal(collectionSet(game.getStateForTests(), 1), 'green');
        });

        it('follows a wild card\'s active set', () => {
            const game = gameWithCollections([['WILD_PROPERTY_GREEN_BLUE']]);
            const state = game.getStateForTests();
            assert.equal(collectionSet(state, 1), 'blue');

            state.cards.get(game.findCardForTests('collection:1', 'WILD_PROPERTY_GREEN_BLUE')).activeSet = 'green';

            assert.equal(collectionSet(state, 1), 'green');
        });

        it('is ambiguous with only super wilds', () => {
            const game = gameWithCollections([['SUPER_WILD_PROPERTY']]);

            assert.equal(collectionSet(game.getStateForTests(), 1), AMBIGUOUS_SET);
        });
    });

    describe('cardFits', () => {
        it('takes a card of the same set and refuses another set', () => {
            const game = buildTestGame({
                hands: { 1: ['PROPERTY_GREEN_2', 'PROPERTY_BLUE_1'] },
                collections: { 1: [['PROPERTY_GREEN_1']] },
            });
            const state = game.getStateForTests();

            assert.isTrue(cardFits(state, game.findCardForTests('hand:1', 'PROPERTY_GREEN_2'), 1));
            assert.isFalse(cardFits(state, game.findCardForTests('hand:1', 'PROPERTY_BLUE_1'), 1));
        });

        it('takes a super wild in any collection', () => {
            const game = buildTestGame({
                hands: { 1: ['SUPER_WILD_PROPERTY'] },
                collections: { 1: [['PROPERTY_BLUE_1']] },
            });
            const state = game.getStateForTests();

            assert.isTrue(cardFits(state, game.findCardForTests('hand:1', 'SUPER_WILD_PROPERTY'), 1));
        });

        it('refuses any card, super wilds included, once the collection is complete', () => {
            const game = buildTestGame({
                hands: { 1: ['PROPERTY_BLUE_1', 'SUPER_WILD_PROPERTY'] },
                collections: { 1: [['PROPERTY_BROWN_1', 'PROPERTY_BROWN_2'], ['PROPERTY_BLUE_2', 'SUPER_WILD_PROPERTY']] },
            });
            const state = game.getStateForTests();
            const blue = game.findCardForTests('hand:1', 'PROPERTY_BLUE_1');
            const superWild = game.findCardForTests('hand:1', 'SUPER_WILD_PROPERTY');

            assert.isFalse(cardFits(state, superWild, 1));
            assert.isFalse(cardFits(state, superWild, 2));
            assert.isFalse(cardFits(state, blue, 2));
        });

        it('takes any card in an ambiguous collection', () => {
            const game = buildTestGame({
                hands: { 1: ['PROPERTY_BLUE_1'] },
                collections: { 1: [['SUPER_WILD_PROPERTY']] },
            });
            const state = game.getStateForTests();

            assert.isTrue(cardFits(state, game.findCardForTests('hand:1', 'PROPERTY_BLUE_1'), 1));
        });
    });

    describe('isComplete', () => {
        it('needs as many cards as the set size', () => {
            const game = gameWithCollections([
                ['PROPERTY_GREEN_1', 'PROPERTY_GREEN_2'],
                ['PROPERTY_GREEN_1', 'PROPERTY_GREEN_2', 'PROPERTY_GREEN_3'],
            ]);
            const state = game.getStateForTests();

            assert.isFalse(isComplete(state, 1));
            assert.isTrue(isComplete(state, 2));
        });

        it('counts wild and super wild cards', () => {
            const game = gameWithCollections([['WILD_PROPERTY_CYAN_BROWN', 'SUPER_WILD_PROPERTY']]);

            assert.isTrue(isComplete(game.getStateForTests(), 1));
        });

        it('is never true for an ambiguous collection', () => {
            const game = gameWithCollections([['SUPER_WILD_PROPERTY', 'SUPER_WILD_PROPERTY']]);

            assert.isFalse(isComplete(game.getStateForTests(), 1));
        });

        it('stays true when the collection holds more than the set needs', () => {
            const game = gameWithCollections([['SUPER_WILD_PROPERTY', 'SUPER_WILD_PROPERTY', 'PROPERTY_BROWN_1']]);

            assert.isTrue(isComplete(game.getStateForTests(), 1));
        });
    });

    describe('completeSetCodes', () => {
        it('counts two complete collections of one set once', () => {
            const game = gameWithCollections([
                ['PROPERTY_BROWN_1', 'PROPERTY_BROWN_2'],
                ['WILD_PROPERTY_CYAN_BROWN', 'SUPER_WILD_PROPERTY'],
                ['PROPERTY_BLUE_1', 'PROPERTY_BLUE_2'],
                ['PROPERTY_GREEN_1'],
            ]);

            assert.deepEqual([...completeSetCodes(game.getStateForTests(), 1)], ['brown', 'blue']);
        });
    });
});
