// The balance advice as pure functions: the suggested step card counts and the missing-number note.
import { describe, expect, it } from 'vitest';
import { playSkip } from '@play/game-playskip';
import { balancedStepCards, missingNumbersWarning } from '@/games/playskip/deckBalance.js';

const DEFAULTS = playSkip.defaultOptions;

// A deck with only NUMBER_1 cards: `count` ordinary cards and no +1s or step cards.
function onlyOneNumber(count) {
    const deck = { ...DEFAULTS.deck, PLUS_1: 0, PLUS_2: 0, MINUS_1: 0 };
    for (let number = 1; number <= 12; number += 1) {
        deck[`NUMBER_${number}`] = 0;
    }
    deck.NUMBER_1 = count;
    return deck;
}

describe('balancedStepCards', () => {
    it('suggests one -1 for every 27 ordinary cards, with two +2s for each', () => {
        expect(balancedStepCards(onlyOneNumber(108))).toEqual({ PLUS_2: 8, MINUS_1: 4 });
    });

    it('never suggests fewer than one -1, even for a deck with no ordinary cards', () => {
        expect(balancedStepCards(onlyOneNumber(0))).toEqual({ PLUS_2: 2, MINUS_1: 1 });
    });

    it('rounds to the nearest -1', () => {
        // 40 / 27 ≈ 1.48 rounds down; 45 / 27 ≈ 1.67 rounds up.
        expect(balancedStepCards(onlyOneNumber(40)).MINUS_1).toBe(1);
        expect(balancedStepCards(onlyOneNumber(45)).MINUS_1).toBe(2);
    });

    it('keeps the +2s at exactly twice the -1s', () => {
        for (const count of [0, 13, 40, 108, 300]) {
            const { PLUS_2, MINUS_1 } = balancedStepCards(onlyOneNumber(count));
            expect(PLUS_2).toBe(2 * MINUS_1);
        }
    });
});

describe('missingNumbersWarning', () => {
    it('is silent when every number has a card', () => {
        expect(missingNumbersWarning(DEFAULTS.deck)).toBeNull();
    });

    it('names the numbers the deck has none of', () => {
        const deck = { ...DEFAULTS.deck, NUMBER_3: 0, NUMBER_7: 0 };
        expect(missingNumbersWarning(deck)).toBe('No cards numbered 3, 7: piles can get stuck there.');
    });
});
