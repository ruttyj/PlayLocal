// Decks as pure functions, so they are tested without React: which cards a deck deals, whether two
// decks are the same, the built-in ones, names for copies, and what the lobby says about a deck.
//
// A room and a preset both store a deck as options, { stepCards, deck }, and deal the special cards
// only while stepCards is on. So decks are counted, compared and shown by the cards they deal
// (dealtCards), never by the stored JSON: a deck with stepCards off may still list some.
import { LIMITS } from '@play/protocol';
import { TOP_NUMBER, optionalCardKeys, replaceWilds } from '@play/game-playskip/special-cards';
import { deckSize } from './deckBalance.js';
import { cardWord, faceOf } from './faces.js';

/** 'NUMBER_1' to 'NUMBER_12'. */
export const NUMBER_KEYS = [];
for (let number = 1; number <= TOP_NUMBER; number += 1) {
    NUMBER_KEYS.push(`NUMBER_${number}`);
}
/** The keys of the cards every deck lists: the numbers, then 'PLUS_1'. */
export const ORDINARY_KEYS = [...NUMBER_KEYS, 'PLUS_1'];

// --- The cards in a deck ----------------------------------------------------------

/** The cards a deck deals, { KEY: count }: ordinary cards first, and none it has no copies of. */
export function dealtCards(options) {
    const { stepCards, deck } = replaceWilds(options);
    const keys = [...ORDINARY_KEYS];
    if (stepCards) {
        keys.push(...optionalCardKeys(deck));
    }

    const cards = {};
    for (const key of keys) {
        if (deck[key] > 0) {
            cards[key] = deck[key];
        }
    }
    return cards;
}

/** The options that deal these counts, { KEY: count }. The special cards are on when there are any. */
export function deckOptions(counts) {
    const deck = {};
    for (const key of ORDINARY_KEYS) {
        deck[key] = counts[key] ?? 0;
    }

    let stepCards = false;
    for (const key of optionalCardKeys(counts)) {
        if (counts[key] > 0) {
            deck[key] = counts[key];
            stepCards = true;
        }
    }
    return { stepCards, deck };
}

/** Whether two decks deal the same cards. */
export function isSameDeck(options, otherOptions) {
    // dealtCards always lists the cards in the same order.
    return JSON.stringify(dealtCards(options)) === JSON.stringify(dealtCards(otherOptions));
}

// --- The player's decks -------------------------------------------------------------

/** The decks everyone has: { id, name, options }. They can be used and copied, not changed. */
export function builtInDecks({ deck }) {
    return [
        { id: 'standard', name: 'Standard', options: { stepCards: false, deck } },
        { id: 'plusAndMinus', name: 'Plus and minus', options: { stepCards: true, deck } },
    ];
}

/**
 * The player's presets as decks, { id, name, options }, by name with 'Deck 2' before 'Deck 10'. A
 * preset may leave out an option that is at its default.
 */
export function savedDecks(presets, defaultOptions) {
    const decks = presets.map((preset) => {
        const { stepCards, deck } = replaceWilds({ ...defaultOptions, ...preset.options });
        return { id: preset.id, name: preset.name, options: { stepCards, deck } };
    });
    return decks.sort((deck, otherDeck) => deck.name.localeCompare(otherDeck.name, undefined, { numeric: true }));
}

/**
 * The one deck the room plays, or null when none deals its cards. A copy deals the same cards as
 * the original, so the deck picked last (`pickedId`) wins, and otherwise the first.
 */
export function deckInUse(decks, roomOptions, pickedId) {
    const matches = decks.filter((deck) => isSameDeck(deck.options, roomOptions));
    return matches.find((deck) => deck.id === pickedId) ?? matches[0] ?? null;
}

// --- Names ----------------------------------------------------------------------------

/** A typed name as the server keeps it: ' Triple  night ' -> 'Triple night'. */
export function tidyName(name) {
    return name.trim().replace(/\s+/g, ' ');
}

/** A free name for a copy: 'Triple night copy', then 'Triple night copy 2'. */
export function copyName(name, takenNames) {
    const original = name.replace(/ copy( \d+)?$/, '');
    for (let number = 1; ; number += 1) {
        const ending = number === 1 ? ' copy' : ` copy ${number}`;
        // A long name is cut to fit, never through the middle of an emoji (half of one is left out).
        const start = original.slice(0, LIMITS.PRESET_NAME_MAX - ending.length).replace(/[\uD800-\uDBFF]$/, '');
        const candidate = start.trimEnd() + ending;
        if (!takenNames.includes(candidate)) {
            return candidate;
        }
    }
}

// --- What a deck shows of itself ---------------------------------------------------------

/** The keys of the cards that show a deck's character: its special cards first, then what it has most of. */
export function showcaseCards(options, limit) {
    const cards = dealtCards(options);
    const special = [];
    const ordinary = [];
    for (const key of Object.keys(cards)) {
        const group = ORDINARY_KEYS.includes(key) ? ordinary : special;
        group.push(key);
    }

    const mostFirst = (key, otherKey) => cards[otherKey] - cards[key];
    return [...special.sort(mostFirst), ...ordinary.sort(mostFirst)].slice(0, limit);
}

/** What is in a deck, for a screen reader: '12 of each number, 18 of +1, 12 of +2, 6 of −1'. */
export function describeCards(options) {
    const cards = dealtCards(options);
    const numbers = NUMBER_KEYS.map((key) => cards[key] ?? 0);
    const isEven = numbers.every((count) => count === numbers[0]);

    const parts = [isEven ? `${numbers[0]} of each number` : `numbers 1 to ${TOP_NUMBER}: ${numbers.join(', ')}`];
    parts.push(`${cards.PLUS_1 ?? 0} of +1`);
    for (const key of optionalCardKeys(cards)) {
        parts.push(`${cards[key]} of ${faceOf({ key }).ariaLabel}`);
    }
    return parts.join(', ');
}

/** The special cards in play, for the lobby: '+2, −1, ×3', or null when there are none. */
export function describeSpecialCards(options) {
    const labels = optionalCardKeys(dealtCards(options)).map((key) => cardWord({ key }));
    return labels.length === 0 ? null : labels.join(', ');
}

/** The size of a deck other than the standard one, for the lobby: '210 cards'; null for the standard one. */
export function describeDeck(options, defaultOptions) {
    if (isSameDeck(options, defaultOptions)) {
        return null;
    }
    return `${deckSize(options)} cards`;
}

// --- The deck picked last -------------------------------------------------------------

const PICKED_KEY = 'play.playskip.deck';

/** The id of the deck this device picked last, or null. */
export function readPickedDeck() {
    try {
        return globalThis.localStorage.getItem(PICKED_KEY);
    } catch {
        return null;
    }
}

export function rememberPickedDeck(id) {
    try {
        globalThis.localStorage.setItem(PICKED_KEY, id);
    } catch {
        // Not kept (private window, storage full): the first deck with the room's cards is shown as in use.
    }
}
