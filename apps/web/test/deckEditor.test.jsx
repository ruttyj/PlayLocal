// The balance advice of the deck editor, as pure functions.
import { describe, expect, it } from 'vitest';
import { playSkip } from '@play/game-playskip';
import { balancedStepCards, deckSize, hasOnlyStepCards, missingNumbersWarning, specialCardWarnings } from '@/games/playskip/deckBalance.js';

const DEFAULTS = playSkip.defaultOptions;
const withSteps = (counts) => ({ stepCards: true, deck: { ...DEFAULTS.deck, ...counts } });

describe('deck balance', () => {
    it('agrees with the default deck of the rules', () => {
        const { PLUS_2, MINUS_1 } = DEFAULTS.deck;
        expect(balancedStepCards(DEFAULTS.deck)).toEqual({ PLUS_2, MINUS_1 });
        expect(specialCardWarnings(withSteps({}))).toEqual([]);
        expect(deckSize(withSteps({}))).toBe(180);
        expect(deckSize(DEFAULTS)).toBe(162);
    });

    it('warns about each way of losing the balance, only while the cards are on', () => {
        expect(specialCardWarnings(withSteps({ MINUS_1: 0 }))[0]).toMatch(/Too many \+2s/);
        expect(specialCardWarnings(withSteps({ PLUS_2: 0 }))[0]).toMatch(/Too many −1s/);
        expect(specialCardWarnings(withSteps({ PLUS_2: 40, MINUS_1: 20 }))).toEqual([expect.stringMatching(/one card in five is a \+2 or −1/)]);
        expect(specialCardWarnings({ ...withSteps({ MINUS_1: 0 }), stepCards: false })).toEqual([]);
    });

    it('weighs any special card by how far it moves a pile on average', () => {
        const { PLUS_2, MINUS_1, ...ordinary } = DEFAULTS.deck;
        const warningsFor = (counts) => specialCardWarnings({ stepCards: true, deck: { ...ordinary, ...counts } });

        // ×2 pulls 5 ahead and ÷2 holds back 4.3, so eight and nine of them all but cancel out.
        expect(warningsFor({ TIMES_2: 8, DIVIDE_2: 9 })).toEqual([]);
        expect(warningsFor({ TIMES_2: 8 })).toEqual([expect.stringMatching(/special cards.* fill faster/)]);
        expect(warningsFor({ DIVIDE_2: 9 })).toEqual([expect.stringMatching(/special cards.* sliding back/)]);
        // A ×12 fills any pile it can go on and no more, so on average it pulls just as far as a ×2.
        expect(warningsFor({ TIMES_12: 8, DIVIDE_2: 9 })).toEqual([]);
        // One bigger than ordinary for each one smaller: no drift, but too many of them.
        expect(warningsFor({ PLUS_2: 30, TIMES_1: 30 })).toEqual([expect.stringMatching(/one card in five is a special card/)]);
        expect(warningsFor({})).toEqual([]);
    });

    it('takes a ± for neutral, as its player picks the way, but for one more special card', () => {
        const withPlusOrMinus = (count) => withSteps({ PLUS_2: 0, MINUS_1: 0, PLUS_OR_MINUS_7: count });
        expect(deckSize(withPlusOrMinus(40))).toBe(202);
        expect(specialCardWarnings(withPlusOrMinus(40))).toEqual([]);
        expect(specialCardWarnings(withPlusOrMinus(41))).toEqual([expect.stringMatching(/one card in five is a special card/)]);
        // Nor does it make up for other cards that are off balance.
        expect(specialCardWarnings(withSteps({ PLUS_2: 24, PLUS_OR_MINUS_2: 6 }))).toEqual([expect.stringMatching(/special cards.* fill faster/)]);
        expect(hasOnlyStepCards({ ...DEFAULTS.deck, PLUS_OR_MINUS_2: 1 })).toBe(false);
    });

    it('counts a play that completes a pile only as far as the next pile starts', () => {
        // One ×3 in the standard deck. On 8 it makes 24, which is only the last 4 cards of the pile.
        expect(specialCardWarnings(withSteps({ TIMES_3: 1 }))).toEqual([]);
        expect(specialCardWarnings(withSteps({ TIMES_3: 2 }))).toEqual([expect.stringMatching(/special cards.* fill faster/)]);
        // A −1 on an empty pile makes 11 but completes nothing: it still takes the pile 1 back.
        expect(specialCardWarnings(withSteps({ MINUS_1: 11 }))).toEqual([expect.stringMatching(/Too many −1s/)]);
    });

    it('knows when +2 and −1 are the only special cards', () => {
        expect(hasOnlyStepCards(DEFAULTS.deck)).toBe(true);
        expect(hasOnlyStepCards({ ...DEFAULTS.deck, TIMES_2: 0 })).toBe(true);
        expect(hasOnlyStepCards({ ...DEFAULTS.deck, TIMES_2: 1 })).toBe(false);
    });

    it('reads a deck without +2 or −1 cards', () => {
        const { PLUS_2, MINUS_1, ...ordinary } = DEFAULTS.deck;
        expect(deckSize({ stepCards: true, deck: ordinary })).toBe(162);
        expect(balancedStepCards(ordinary)).toEqual({ PLUS_2, MINUS_1 });
    });

    it('allows a small change without nagging', () => {
        expect(specialCardWarnings(withSteps({ PLUS_2: 10 }))).toEqual([]);
        expect(specialCardWarnings(withSteps({ MINUS_1: 8 }))).toEqual([]);
    });

    it('balances any deck into one with nothing to warn about, that can be played', () => {
        for (const copies of [3, 5, 12, 25, 40]) {
            const deck = Object.fromEntries(Object.keys(DEFAULTS.deck).map((key) => [key, copies]));
            const balanced = { ...deck, ...balancedStepCards(deck) };
            expect(specialCardWarnings({ stepCards: true, deck: balanced })).toEqual([]);
            expect(playSkip.validateOptions({ ...DEFAULTS, stockSize: 5, stepCards: true, deck: balanced })).toBeNull();
        }
    });

    it('names numbers the deck has none of', () => {
        expect(missingNumbersWarning(DEFAULTS.deck)).toBeNull();
        expect(missingNumbersWarning({ ...DEFAULTS.deck, NUMBER_5: 0, NUMBER_7: 0 })).toMatch(/5, 7/);
    });
});
