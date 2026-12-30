// PlaySkip's decks as pure functions: the cards a deck deals, which deck a room plays, names for
// copies, and what is said about a deck.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LIMITS, validatePreset } from '@play/protocol';
import { playSkip } from '@play/game-playskip';
import { deckSize } from '@/games/playskip/deckBalance.js';
import {
    builtInDecks,
    copyName,
    dealtCards,
    deckInUse,
    deckOptions,
    describeCards,
    describeDeck,
    describeSpecialCards,
    isSameDeck,
    readPickedDeck,
    rememberPickedDeck,
    savedDecks,
    showcaseCards,
    tidyName,
} from '@/games/playskip/decks.js';

const DEFAULTS = playSkip.defaultOptions;
const optionsWith = (counts, stepCards = true) => ({ stepCards, deck: { ...DEFAULTS.deck, ...counts } });
/** The default deck as it was saved when it had wilds instead of +1s. */
const { PLUS_1, ...withoutPlusOnes } = DEFAULTS.deck;
const OLD_DECK = { ...withoutPlusOnes, WILD: PLUS_1 };

describe('the cards in a deck', () => {
    it('leaves out the special cards of a deck that has them turned off', () => {
        const cards = dealtCards(optionsWith({ TIMES_3: 4 }, false));
        expect(cards).toMatchObject({ NUMBER_1: 12, PLUS_1: 18 });
        expect(Object.keys(cards)).toHaveLength(13);
        expect(dealtCards(optionsWith({ TIMES_3: 4 }))).toMatchObject({ PLUS_2: 12, MINUS_1: 6, TIMES_3: 4 });
    });

    it('leaves out cards without copies', () => {
        const cards = dealtCards(optionsWith({ NUMBER_7: 0, PLUS_2: 0 }));
        expect(cards).not.toHaveProperty('NUMBER_7');
        expect(cards).not.toHaveProperty('PLUS_2');
    });

    it('turns the special cards on exactly when there are any', () => {
        expect(deckOptions({ NUMBER_1: 90, TIMES_3: 0 })).toMatchObject({ stepCards: false, deck: { NUMBER_1: 90, NUMBER_2: 0, PLUS_1: 0 } });
        expect(deckOptions({ NUMBER_1: 90, TIMES_3: 0 }).deck).not.toHaveProperty('TIMES_3');
        expect(deckOptions({ NUMBER_1: 90, TIMES_3: 1 })).toMatchObject({ stepCards: true, deck: { TIMES_3: 1 } });
        // The +1 is dealt either way.
        expect(deckOptions({ PLUS_1: 90 })).toMatchObject({ stepCards: false, deck: { PLUS_1: 90 } });
    });

    it('makes options the game takes, that deal the same cards', () => {
        for (const options of [DEFAULTS, optionsWith({}), optionsWith({ NUMBER_7: 0, DIVIDE_12: 9 }), optionsWith({ PLUS_1: 40 }, false)]) {
            const made = deckOptions(dealtCards(options));
            expect(isSameDeck(made, options)).toBe(true);
            expect(playSkip.validateOptions({ ...DEFAULTS, ...made })).toBeNull();
        }
    });

    it('compares decks by the cards they deal, not by how they are stored', () => {
        const { PLUS_2, MINUS_1, ...ordinary } = DEFAULTS.deck;
        expect(isSameDeck(DEFAULTS, { stepCards: true, deck: ordinary })).toBe(true);
        expect(isSameDeck(DEFAULTS, optionsWith({ PLUS_2: 500 }, false))).toBe(true);
        expect(isSameDeck(DEFAULTS, optionsWith({}))).toBe(false);
        expect(isSameDeck(optionsWith({}), { stepCards: true, deck: { MINUS_1, PLUS_2, ...ordinary } })).toBe(true);
        expect(isSameDeck(optionsWith({ TIMES_3: 0 }), optionsWith({}))).toBe(true);
        expect(isSameDeck(optionsWith({ TIMES_3: 1 }), optionsWith({ TIMES_4: 1 }))).toBe(false);
    });
});

describe('the player\'s decks', () => {
    it('has a built-in deck without and one with the default special cards', () => {
        const [standard, plusAndMinus] = builtInDecks(DEFAULTS);
        expect([standard.name, deckSize(standard.options)]).toEqual(['Standard', 162]);
        expect([plusAndMinus.name, deckSize(plusAndMinus.options)]).toEqual(['Plus and minus', 180]);
        expect(isSameDeck(standard.options, DEFAULTS)).toBe(true);
        for (const { options } of [standard, plusAndMinus]) {
            expect(options.deck).toMatchObject({ PLUS_1: 18 });
            expect(options.deck).not.toHaveProperty('WILD');
        }
    });

    it('fills in what a preset leaves out, and sorts by name with numbers in order', () => {
        const presets = [
            { id: 'a', name: 'Deck 10', options: { stepCards: true } },
            { id: 'b', name: 'deck 2', options: {} },
            { id: 'c', name: 'Any', options: optionsWith({ PLUS_1: 30 }, false) },
        ];
        const decks = savedDecks(presets, DEFAULTS);
        expect(decks.map((deck) => deck.name)).toEqual(['Any', 'deck 2', 'Deck 10']);
        expect(decks[0].options.deck.PLUS_1).toBe(30);
        expect(decks[1].options).toEqual({ stepCards: false, deck: DEFAULTS.deck });
        expect(decks[2].options).toEqual({ stepCards: true, deck: DEFAULTS.deck });
        expect(presets[0].name).toBe('Deck 10');
    });

    it('finds the one deck a room plays, the last picked of equal ones', () => {
        const decks = [
            { id: 'one', options: optionsWith({}) },
            { id: 'two', options: optionsWith({}) },
            { id: 'three', options: DEFAULTS },
        ];
        expect(deckInUse(decks, optionsWith({}), 'two').id).toBe('two');
        expect(deckInUse(decks, optionsWith({}), null).id).toBe('one');
        // Picked last, but the room plays other cards since.
        expect(deckInUse(decks, optionsWith({}), 'three').id).toBe('one');
        expect(deckInUse(decks, optionsWith({ PLUS_1: 1 }), 'one')).toBeNull();
    });
});

describe('a deck saved with wilds', () => {
    it('is the same deck with +1s', () => {
        for (const stepCards of [false, true]) {
            const old = { stepCards, deck: OLD_DECK };
            const now = { stepCards, deck: DEFAULTS.deck };
            expect(dealtCards(old)).toEqual(dealtCards(now));
            expect(isSameDeck(old, now)).toBe(true);
            expect(deckSize(old)).toBe(deckSize(now));
            expect(describeCards(old)).toBe(describeCards(now));
        }
        expect(isSameDeck({ stepCards: false, deck: { ...OLD_DECK, WILD: 17 } }, DEFAULTS)).toBe(false);
    });

    it('is changed to +1s when it is read from the player\'s presets', () => {
        const [old] = savedDecks([{ id: 'old', name: 'Old', options: { stepCards: true, deck: { ...OLD_DECK, WILD: 7 } } }], DEFAULTS);
        expect(old.options).toEqual(optionsWith({ PLUS_1: 7 }));
    });

    it('is not called changed in the lobby while it is the standard one', () => {
        expect(describeDeck({ stepCards: false, deck: OLD_DECK }, DEFAULTS)).toBeNull();
        expect(describeDeck({ stepCards: false, deck: { ...OLD_DECK, WILD: 48 } }, DEFAULTS)).toBe('192 cards');
        expect(describeSpecialCards({ stepCards: true, deck: OLD_DECK })).toBe('+2, −1');
    });
});

describe('deck names', () => {
    it('tidies a name the way the server does', () => {
        for (const typed of [' Triple  night ', 'Plain', ' tab\tand\nline ']) {
            const { value } = validatePreset({ name: typed, options: { stepCards: true } });
            expect(tidyName(typed)).toBe(value.name);
        }
        expect(tidyName('   ')).toBe('');
    });

    it('numbers copies until the name is free', () => {
        expect(copyName('Standard', [])).toBe('Standard copy');
        expect(copyName('Standard', ['Standard copy'])).toBe('Standard copy 2');
        expect(copyName('Standard', ['Standard copy', 'Standard copy 2', 'Standard copy 3'])).toBe('Standard copy 4');
        expect(copyName('Standard copy', ['Standard copy'])).toBe('Standard copy 2');
        expect(copyName('Standard copy 2', ['Standard copy', 'Standard copy 2'])).toBe('Standard copy 3');
    });

    it('cuts a long name to fit, without breaking an emoji', () => {
        const taken = [];
        for (const name of ['x'.repeat(LIMITS.PRESET_NAME_MAX), '🃏'.repeat(LIMITS.PRESET_NAME_MAX / 2), `${'word '.repeat(5)}end`]) {
            for (let copies = 0; copies < 3; copies += 1) {
                const copy = copyName(name, taken);
                expect(taken).not.toContain(copy);
                expect(validatePreset({ name: copy, options: {} })).toMatchObject({ ok: true, value: { name: copy } });
                expect(copy.isWellFormed()).toBe(true);
                taken.push(copy);
            }
        }
    });
});

describe('what is said and shown of a deck', () => {
    it('shows special cards first, then what the deck has most of', () => {
        expect(showcaseCards(DEFAULTS, 3)).toEqual(['PLUS_1', 'NUMBER_1', 'NUMBER_2']);
        expect(showcaseCards(optionsWith({}), 3)).toEqual(['PLUS_2', 'MINUS_1', 'PLUS_1']);
        expect(showcaseCards(optionsWith({ TIMES_3: 20, NUMBER_9: 80, MINUS_1: 0 }), 3)).toEqual(['TIMES_3', 'PLUS_2', 'NUMBER_9']);
    });

    it('describes the cards for a screen reader', () => {
        expect(describeCards(DEFAULTS)).toBe('12 of each number, 18 of +1');
        expect(describeCards(optionsWith({ PLUS_1: 0 }))).toBe('12 of each number, 0 of +1, 12 of +2, 6 of −1');
        expect(describeCards(optionsWith({ PLUS_OR_MINUS_3: 5 }))).toBe('12 of each number, 18 of +1, 12 of +2, 6 of −1, 5 of ±3');
        expect(describeCards(optionsWith({ NUMBER_7: 0 }, false))).toBe('numbers 1 to 12: 12, 12, 12, 12, 12, 12, 0, 12, 12, 12, 12, 12, 18 of +1');
    });

    it('tells the lobby which special cards are in play, and the size of a deck of its own', () => {
        expect(describeSpecialCards(DEFAULTS)).toBeNull();
        // The +1 is in every deck, so it is not worth a mention.
        expect(describeSpecialCards(optionsWith({ PLUS_2: 0, MINUS_1: 0 }))).toBeNull();
        expect(describeSpecialCards(optionsWith({ TIMES_3: 2 }))).toBe('+2, −1, ×3');
        expect(describeSpecialCards(optionsWith({ TIMES_OR_DIVIDE_3: 1, PLUS_OR_MINUS_3: 5, TIMES_3: 2, PLUS_2: 0 }))).toBe('−1, ×3, ±3, ×÷3');
        expect(describeDeck(DEFAULTS, DEFAULTS)).toBeNull();
        expect(describeDeck(optionsWith({ PLUS_2: 500 }, false), DEFAULTS)).toBeNull();
        expect(describeDeck(optionsWith({ PLUS_1: 48 }, false), DEFAULTS)).toBe('192 cards');
    });
});

describe('the deck picked last', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        localStorage.clear();
    });

    it('is remembered on this device', () => {
        expect(readPickedDeck()).toBeNull();
        rememberPickedDeck('standard');
        expect(readPickedDeck()).toBe('standard');
    });

    it('is simply not known where the browser keeps nothing', () => {
        const refuse = () => {
            throw new Error('denied');
        };
        vi.stubGlobal('localStorage', { getItem: refuse, setItem: refuse });
        expect(() => rememberPickedDeck('standard')).not.toThrow();
        expect(readPickedDeck()).toBeNull();
    });
});
