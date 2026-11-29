import { assert } from 'chai';
import { describe, it } from 'mocha';

import { CARD_DEFINITIONS } from '../../src/cards/definitions.js';
import { DECKS } from '../../src/cards/decks.js';
import { CardStore } from '@play/core';
import Card, { createCard } from '../../src/state/Card.js';

describe('state: Card', () => {
    it('starts a normal property card on its set', () => {
        const card = new Card(1, 'PROPERTY_BLUE_1', CARD_DEFINITIONS.PROPERTY_BLUE_1);
        assert.equal(card.activeSet, 'blue');
        assert.deepEqual(card.sets(), ['blue']);
    });

    it('starts wild cards on their first set, where the old engine put them', () => {
        const expectedStartSets = {
            WILD_PROPERTY_RED_YELLOW: 'red',
            WILD_PROPERTY_GREEN_BLUE: 'blue',
            WILD_PROPERTY_CYAN_BROWN: 'brown',
            WILD_PROPERTY_CYAN_BLACK: 'cyan',
            WILD_PROPERTY_GREEN_BLACK: 'green',
            WILD_PROPERTY_PINK_BLACK: 'pink',
            WILD_PROPERTY_ORANGE_PURPLE: 'purple',
            SUPER_WILD_PROPERTY: 'ambiguous',
        };

        for (const [key, set] of Object.entries(expectedStartSets)) {
            const card = new Card(1, key, CARD_DEFINITIONS[key]);
            assert.equal(card.activeSet, set, key);
            assert.equal(card.activeSet, card.sets()[0], key);
        }
    });

    it('gives non-property cards no active set and no sets', () => {
        const card = new Card(1, 'CASH_5', CARD_DEFINITIONS.CASH_5);
        assert.isNull(card.activeSet);
        assert.deepEqual(card.sets(), []);
    });

    it('reads tags and value from the definition', () => {
        const card = new Card(7, 'DEBT_CALL', CARD_DEFINITIONS.DEBT_CALL);
        assert.isTrue(card.hasTag('contestable'));
        assert.isFalse(card.hasTag('cash'));
        assert.equal(card.value(), 3);
    });

    it('treats a missing value as 0', () => {
        const card = new Card(1, 'ODD', { type: 'action', tags: [] });
        assert.equal(card.value(), 0);
    });
});

describe('state: CardStore', () => {
    it('builds one card per copy, with ids from 1', () => {
        const store = new CardStore(CARD_DEFINITIONS, DECKS.standard, createCard);

        assert.lengthOf(store.all(), 106);
        assert.deepEqual(store.ids().slice(0, 3), [1, 2, 3]);
        assert.equal(store.ids()[105], 106);
        assert.instanceOf(store.get(1), Card);
        assert.equal(store.get(1).key, 'PROPERTY_BLUE_1');
    });

    it('returns null for an unknown id', () => {
        const store = new CardStore(CARD_DEFINITIONS, DECKS.cash, createCard);
        assert.isNull(store.get(999));
    });

    it('gives each copy its own active set', () => {
        const store = new CardStore(CARD_DEFINITIONS, { WILD_PROPERTY_RED_YELLOW: 2 }, createCard);
        store.get(1).activeSet = 'yellow';
        assert.equal(store.get(2).activeSet, 'red');
    });

    it('throws for a deck key with no definition', () => {
        assert.throws(() => new CardStore(CARD_DEFINITIONS, { NOT_A_CARD: 1 }, createCard), /NOT_A_CARD/);
    });
});
