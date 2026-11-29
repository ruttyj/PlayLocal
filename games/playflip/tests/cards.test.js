import { assert } from 'chai';
import { Card } from '@play/core';
import { CardKind, ActionId, CARD_DEFINITIONS, DECK_LIST } from '../src/index.js';
import { scoreCards } from '../src/scoring.js';
import { startMatch } from './helpers.js';

const countOfKind = (kind) => {
    let count = 0;
    for (const [key, copies] of Object.entries(DECK_LIST)) {
        if (CARD_DEFINITIONS[key].kind === kind) {
            count += copies;
        }
    }
    return count;
};

const cardsFor = (keys) => {
    return keys.map((key, index) => new Card(index + 1, key, CARD_DEFINITIONS[key]));
};

const NO_LUCKY_SEVEN = { hasLuckySeven: false, luckySevenBonus: 15 };

describe('PlayFlip cards', () => {
    describe('the deck', () => {
        it('has 94 cards, all in the deck when the match is set up', () => {
            const runtime = startMatch();
            const state = runtime.getStateForTests();

            assert.lengthOf(state.cards.ids(), 94);
            let onTable = 0;
            for (const zoneId of state.zones.zoneIds()) {
                onTable += state.zones.count(zoneId);
            }
            assert.equal(onTable, 94);
        });

        it('has one 0 and N copies of each number N from 1 to 12', () => {
            assert.equal(DECK_LIST.NUMBER_0, 1);
            for (let number = 1; number <= 12; number += 1) {
                assert.equal(DECK_LIST[`NUMBER_${number}`], number, `number ${number}`);
                assert.equal(CARD_DEFINITIONS[`NUMBER_${number}`].number, number);
            }
            assert.equal(countOfKind(CardKind.NUMBER), 79);
        });

        it('has +2, +4, +6, +8, +10 and one x2 modifier', () => {
            for (const bonus of [2, 4, 6, 8, 10]) {
                assert.equal(DECK_LIST[`PLUS_${bonus}`], 1);
                assert.equal(CARD_DEFINITIONS[`PLUS_${bonus}`].bonus, bonus);
            }
            assert.equal(DECK_LIST.TIMES_2, 1);
            assert.equal(CARD_DEFINITIONS.TIMES_2.multiplier, 2);
            assert.equal(countOfKind(CardKind.MODIFIER), 6);
        });

        it('has three each of Lock In, Triple Draw and Lifeline', () => {
            assert.deepEqual(
                [DECK_LIST.LOCK_IN, DECK_LIST.TRIPLE_DRAW, DECK_LIST.LIFELINE],
                [3, 3, 3],
            );
            assert.equal(CARD_DEFINITIONS.LOCK_IN.action, ActionId.LOCK_IN);
            assert.equal(CARD_DEFINITIONS.TRIPLE_DRAW.action, ActionId.TRIPLE_DRAW);
            assert.equal(CARD_DEFINITIONS.LIFELINE.action, ActionId.LIFELINE);
            assert.equal(countOfKind(CardKind.ACTION), 9);
        });

        it('names every card for the client', () => {
            assert.equal(CARD_DEFINITIONS.NUMBER_7.name, '7');
            assert.equal(CARD_DEFINITIONS.PLUS_10.name, '+10');
            assert.equal(CARD_DEFINITIONS.TIMES_2.name, 'x2');
            assert.equal(CARD_DEFINITIONS.TRIPLE_DRAW.name, 'Triple Draw');
            for (const definition of Object.values(CARD_DEFINITIONS)) {
                assert.isString(definition.name);
            }
        });
    });

    describe('scoring a line', () => {
        it('adds up the numbers', () => {
            const cards = cardsFor(['NUMBER_0', 'NUMBER_3', 'NUMBER_12']);
            assert.equal(scoreCards(cards, NO_LUCKY_SEVEN), 15);
        });

        it('adds the bonuses', () => {
            const cards = cardsFor(['NUMBER_5', 'PLUS_4', 'PLUS_10']);
            assert.equal(scoreCards(cards, NO_LUCKY_SEVEN), 19);
        });

        it('doubles only the numbers with x2, then adds the bonuses', () => {
            const cards = cardsFor(['NUMBER_5', 'NUMBER_8', 'TIMES_2', 'PLUS_4']);
            assert.equal(scoreCards(cards, NO_LUCKY_SEVEN), 13 * 2 + 4);
        });

        it('scores modifiers alone, with no numbers', () => {
            const cards = cardsFor(['TIMES_2', 'PLUS_6']);
            assert.equal(scoreCards(cards, NO_LUCKY_SEVEN), 6);
        });

        it('adds the Lucky Seven bonus after everything else', () => {
            const cards = cardsFor(['NUMBER_1', 'NUMBER_2', 'TIMES_2', 'PLUS_2']);
            assert.equal(scoreCards(cards, { hasLuckySeven: true, luckySevenBonus: 15 }), 3 * 2 + 2 + 15);
            assert.equal(scoreCards(cards, { hasLuckySeven: true, luckySevenBonus: 30 }), 3 * 2 + 2 + 30);
        });

        it('gives action cards no value', () => {
            const cards = cardsFor(['NUMBER_4', 'LIFELINE', 'LOCK_IN', 'TRIPLE_DRAW']);
            assert.equal(scoreCards(cards, NO_LUCKY_SEVEN), 4);
        });
    });
});
