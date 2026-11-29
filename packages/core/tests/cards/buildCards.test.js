import { assert } from 'chai';
import { buildCards, combineDecks } from '../../src/cards/buildCards.js';

// buildCards only looks definitions up by key, so plain objects stand in for real cards.
const DEFINITIONS = {
    CASH_5: { value: 5 },
    SKIP: { value: 2 },
};

describe('cards: buildCards and combineDecks', () => {
    it('gives ids from 1 in deck-list order', () => {
        const cards = buildCards(DEFINITIONS, { CASH_5: 2, SKIP: 1 });

        assert.deepEqual(
            cards.map((card) => [card.id, card.key]),
            [[1, 'CASH_5'], [2, 'CASH_5'], [3, 'SKIP']],
        );
        assert.strictEqual(cards[2].definition, DEFINITIONS.SKIP);
    });

    it('throws for a key with no definition', () => {
        assert.throws(
            () => buildCards(DEFINITIONS, { CASH_5: 1, NOT_A_CARD: 1 }),
            /NOT_A_CARD/,
        );
    });

    it('adds counts together and keeps first-seen key order', () => {
        const combined = combineDecks({ CASH_1: 1, CASH_2: 1 }, { CASH_3: 2, CASH_1: 2 });
        assert.deepEqual(combined, { CASH_1: 3, CASH_2: 1, CASH_3: 2 });
        assert.deepEqual(Object.keys(combined), ['CASH_1', 'CASH_2', 'CASH_3']);
    });
});
