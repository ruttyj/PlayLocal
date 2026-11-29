import { assert } from 'chai';
import { Card, CardStore, viewCard } from '../../src/index.js';

const DEFINITIONS = {
    ONE: { number: 1, tags: ['number'] },
    WILD: { tags: ['wild'] },
    PLAIN: {},
};

// A game's own card type: a face-up flag in the state bag.
class FlipCard extends Card {
    constructor(id, key, definition) {
        super(id, key, definition);
        this.state.faceUp = false;
    }
}

describe('Card', () => {
    it('reads tags from the definition, and has none without a tags list', () => {
        const card = new Card(1, 'ONE', DEFINITIONS.ONE);

        assert.isTrue(card.hasTag('number'));
        assert.isFalse(card.hasTag('wild'));
        assert.isFalse(new Card(2, 'PLAIN', DEFINITIONS.PLAIN).hasTag('number'));
    });

    it('starts with an empty state bag', () => {
        assert.deepEqual(new Card(1, 'ONE', DEFINITIONS.ONE).state, {});
    });

    it('views as id, key and a copy of the state', () => {
        const card = new FlipCard(3, 'WILD', DEFINITIONS.WILD);
        const view = viewCard(card);

        assert.deepEqual(view, { id: 3, key: 'WILD', faceUp: false });
        view.faceUp = true;
        assert.isFalse(card.state.faceUp, 'the view shares nothing with the card');
    });
});

describe('CardStore', () => {
    it('makes one plain Card per copy, ids from 1 in deck-list order', () => {
        const store = new CardStore(DEFINITIONS, { WILD: 1, ONE: 2 });

        assert.deepEqual(store.ids(), [1, 2, 3]);
        assert.deepEqual(store.all().map(card => card.key), ['WILD', 'ONE', 'ONE']);
        assert.instanceOf(store.get(1), Card);
        assert.strictEqual(store.get(2).definition, DEFINITIONS.ONE);
    });

    it('returns null for an unknown or malformed id', () => {
        const store = new CardStore(DEFINITIONS, { ONE: 1 });

        assert.isNull(store.get(2));
        assert.isNull(store.get('1'));
    });

    it('builds cards with the game\'s factory, each with its own state', () => {
        const createCard = (id, key, definition) => new FlipCard(id, key, definition);
        const store = new CardStore(DEFINITIONS, { ONE: 2 }, createCard);

        store.get(1).state.faceUp = true;

        assert.instanceOf(store.get(1), FlipCard);
        assert.isFalse(store.get(2).state.faceUp);
    });

    it('lists the definitions in play once each, as copies', () => {
        const store = new CardStore(DEFINITIONS, { ONE: 2, WILD: 1 });
        const definitions = store.definitionsInPlay();

        assert.deepEqual(definitions, { ONE: DEFINITIONS.ONE, WILD: DEFINITIONS.WILD });
        definitions.ONE.number = 99;
        assert.equal(DEFINITIONS.ONE.number, 1);
    });

    it('throws for a deck key with no definition', () => {
        assert.throws(() => new CardStore(DEFINITIONS, { NOPE: 1 }), /NOPE/);
    });
});
