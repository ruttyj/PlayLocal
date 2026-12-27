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

describe('the cards in a deck', () => {
    it('leaves out the special cards of a deck that has them turned off', () => {
        const cards = dealtCards(optionsWith({ TIMES_3: 4 }, false));
        expect(cards).toMatchObject({ NUMBER_1: 12, WILD: 18 });
        expect(Object.keys(cards)).toHaveLength(13);
        expect(dealtCards(optionsWith({ TIMES_3: 4 }))).toMatchObject({ PLUS_2: 12, MINUS_1: 6, TIMES_3: 4 });
    });

    it('leaves out cards without copies', () => {
        const cards = dealtCards(optionsWith({ NUMBER_7: 0, PLUS_2: 0 }));
        expect(cards).not.toHaveProperty('NUMBER_7');
        expect(cards).not.toHaveProperty('PLUS_2');
    });

    it('turns the special cards on exactly when there are any', () => {
        expect(deckOptions({ NUMBER_1: 90, TIMES_3: 0 })).toMatchObject({ stepCards: false, deck: { NUMBER_1: 90, NUMBER_2: 0, WILD: 0 } });
        expect(deckOptions({ NUMBER_1: 90, TIMES_3: 0 }).deck).not.toHaveProperty('TIMES_3');
        expect(deckOptions({ NUMBER_1: 90, TIMES_3: 1 })).toMatchObject({ stepCards: true, deck: { TIMES_3: 1 } });
    });

    it('makes options the game takes, that deal the same cards', () => {
        for (const options of [DEFAULTS, optionsWith({}), optionsWith({ NUMBER_7: 0, DIVIDE_12: 9 }), optionsWith({ WILD: 40 }, false)]) {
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
    });

    it('fills in what a preset leaves out, and sorts by name with numbers in order', () => {
        const presets = [
            { id: 'a', name: 'Deck 10', options: { stepCards: true } },
            { id: 'b', name: 'deck 2', options: {} },
            { id: 'c', name: 'Any', options: optionsWith({ WILD: 30 }, false) },
        ];
        const decks = savedDecks(presets, DEFAULTS);
        expect(decks.map((deck) => deck.name)).toEqual(['Any', 'deck 2', 'Deck 10']);
        expect(decks[0].options.deck.WILD).toBe(30);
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
        expect(deckInUse(decks, optionsWith({ WILD: 1 }), 'one')).toBeNull();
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
        expect(showcaseCards(DEFAULTS, 3)).toEqual(['WILD', 'NUMBER_1', 'NUMBER_2']);
        expect(showcaseCards(optionsWith({}), 3)).toEqual(['PLUS_2', 'MINUS_1', 'WILD']);
        expect(showcaseCards(optionsWith({ TIMES_3: 20, NUMBER_9: 80, MINUS_1: 0 }), 3)).toEqual(['TIMES_3', 'PLUS_2', 'NUMBER_9']);
    });

    it('describes the cards for a screen reader', () => {
        expect(describeCards(DEFAULTS)).toBe('12 of each number, 18 wilds');
        expect(describeCards(optionsWith({ WILD: 1 }))).toBe('12 of each number, 1 wild, 12 of +2, 6 of −1');
        expect(describeCards(optionsWith({ NUMBER_7: 0 }, false))).toBe('numbers 1 to 12: 12, 12, 12, 12, 12, 12, 0, 12, 12, 12, 12, 12, 18 wilds');
    });

    it('tells the lobby which special cards are in play, and the size of a deck of its own', () => {
        expect(describeSpecialCards(DEFAULTS)).toBeNull();
        expect(describeSpecialCards(optionsWith({ PLUS_2: 0, MINUS_1: 0 }))).toBeNull();
        expect(describeSpecialCards(optionsWith({ TIMES_3: 2 }))).toBe('+2, −1, ×3');
        expect(describeDeck(DEFAULTS, DEFAULTS)).toBeNull();
        expect(describeDeck(optionsWith({ PLUS_2: 500 }, false), DEFAULTS)).toBeNull();
        expect(describeDeck(optionsWith({ WILD: 48 }, false), DEFAULTS)).toBe('192 cards');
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
