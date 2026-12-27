// PlaySkip's special cards: each changes the number a build pile is at by an operation and an
// amount, such as +2, −1, ×3 or ÷2. The key says both (PLUS_2, DIVIDE_3), so a deck stays a flat
// { KEY: count } and the host can put any of them in it.
//
// The web client imports this file too, as '@play/game-playskip/special-cards'. Keep it free of
// imports, so nothing else of the game (or of @play/core) ends up in the browser.

// --- Operations -------------------------------------------------------

// The only list of operations: the option check, the card definitions, the faces and the lobby's
// deck editor all follow it. Add new ones at the end: card ids are given out in this order, and a
// saved match replays by card id.
//   symbol         shown before the amount
//   fitsEmptyPile  whether the card may go on a build pile at 0, as it may on any other. Not × and ÷:
//                  they would leave it at 0, which only makes them a free way to be rid of a card.
//   apply          (value, amount) -> a whole number, for a build pile at `value` (0 to 11).
//                  playResult takes it round modulo 12.
const OPERATIONS = {
    PLUS: { symbol: '+', fitsEmptyPile: true, apply: (value, amount) => value + amount },
    MINUS: { symbol: '−', fitsEmptyPile: true, apply: (value, amount) => value - amount },
    // Temporary: × and ÷ may go on an empty pile until match 802a003a ends. A ×3 was played that way
    // in it before the rule, and its saved moves must still replay. Then set both to false again.
    TIMES: { symbol: '×', fitsEmptyPile: true, apply: (value, amount) => value * amount },
    // Rounds down: 7 ÷ 2 is 3.
    DIVIDE: { symbol: '÷', fitsEmptyPile: true, apply: (value, amount) => Math.floor(value / amount) },
};

// --- Limits -----------------------------------------------------------

// Amounts are whole numbers from 1 to this, so nothing is ever divided by 0.
const MAX_AMOUNT = 99;

// The most cards a host may put in a deck, of all kinds together.
const MAX_DECK_SIZE = 1000;

// --- Keys and labels --------------------------------------------------

// { operation: 'TIMES', amount: 3 } -> 'TIMES_3'
const specialKey = ({ operation, amount }) => {
    return `${operation}_${amount}`;
};

// 'TIMES_3' -> { operation: 'TIMES', amount: 3 }, and null for anything that isn't a special
// card's key. Keys come from clients, so only the one way of writing each card is accepted: no
// 'TIMES_03', 'TIMES_0' or 'TIMES_1.5'.
const parseSpecialKey = (key) => {
    const match = /^([A-Z_]+)_([1-9]\d*)$/.exec(key);
    if (!match || !Object.hasOwn(OPERATIONS, match[1])) {
        return null;
    }

    const amount = Number(match[2]);
    if (amount > MAX_AMOUNT) {
        return null;
    }
    return { operation: match[1], amount };
};

// { operation: 'TIMES', amount: 3 } -> '×3'
const specialLabel = ({ operation, amount }) => {
    return `${OPERATIONS[operation].symbol}${amount}`;
};

const compareSpecialCards = (a, b) => {
    if (a.operation === b.operation) {
        return a.amount - b.amount;
    }
    const operations = Object.keys(OPERATIONS);
    return operations.indexOf(a.operation) - operations.indexOf(b.operation);
};

// The special cards a deck lists, by operation and then amount: [{ key, operation, amount }].
const specialCardsIn = (deck) => {
    const specialCards = [];
    for (const key of Object.keys(deck)) {
        const card = parseSpecialKey(key);
        if (card !== null) {
            specialCards.push({ key, ...card });
        }
    }
    return specialCards.sort(compareSpecialCards);
};

// --- What a play makes of a build pile --------------------------------

// A build pile climbs 1 -> TOP_NUMBER, then is cleared.
const TOP_NUMBER = 12;

// What a card makes of a build pile at `value` (0 to 11, where 0 is empty): { value, isComplete }.
//   definition  the card's. A special card has { operation, amount }; any other card moves the
//               pile on by 1, as a +1 would.
//   value       the pile's new number, round modulo 12. Landing exactly on a multiple of 12 is
//               12, a full pile; 0 means the card emptied it.
//   isComplete  whether the pile reached 12 or went past it, so it is cleared. Going below 0
//               wraps round without completing anything: −1 on an empty pile makes 11.
const playResult = (value, { operation = 'PLUS', amount = 1 }) => {
    const reached = OPERATIONS[operation].apply(value, amount);
    const isComplete = reached >= TOP_NUMBER;
    const wrapped = ((reached % TOP_NUMBER) + TOP_NUMBER) % TOP_NUMBER;
    if (isComplete && wrapped === 0) {
        return { value: TOP_NUMBER, isComplete };
    }
    return { value: wrapped, isComplete };
};

export {
    OPERATIONS,
    MAX_AMOUNT,
    MAX_DECK_SIZE,
    TOP_NUMBER,
    specialKey,
    parseSpecialKey,
    specialLabel,
    specialCardsIn,
    playResult,
};
