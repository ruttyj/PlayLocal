// Advice on the host's deck: what is off balance, and the +2 and -1 counts that would put it
// right. Pure, so it is tested without React. The server refuses only decks that can't be dealt;
// anything else is the host's choice, so these are warnings.
//
// An ordinary card moves a build pile on by 1. A special card's pull is how much further than that
// it moves one on average: 1 for a +2, -2 for a -1, 5 for a ×2. When the pulls in a deck cancel
// out, as two +2s for every -1 do, piles complete at the usual pace.
import { OPERATIONS, TOP_NUMBER, actionKeysIn, choicesOf, playResult, replaceWilds, specialCardsIn } from '@play/game-playskip/special-cards';

const PLUS_TWOS_PER_MINUS_ONE = 2;
// One -1 for this many ordinary cards, so with its two +2s the special cards are a tenth of the deck.
const ORDINARY_CARDS_PER_MINUS_ONE = 27;
// How far the average move may be from 1 before the host is told.
const MAX_DRIFT = 0.05;
// Special cards fit almost anywhere, so past this share of the deck the numbers hardly matter.
const MAX_SPECIAL_SHARE = 0.2;

function countOrdinary(deck) {
    let count = deck.PLUS_1;
    for (let number = 1; number <= TOP_NUMBER; number += 1) {
        count += deck[`NUMBER_${number}`];
    }
    return count;
}

function countSpecial(deck) {
    let count = 0;
    for (const { key } of specialCardsIn(deck)) {
        count += deck[key];
    }
    return count;
}

/** How many cards are dealt from: the special cards count only when they are on. */
export function deckSize(options) {
    const { deck, stepCards } = replaceWilds(options);
    const ordinary = countOrdinary(deck);
    if (!stepCards) {
        return ordinary;
    }

    let total = ordinary + countSpecial(deck);
    for (const key of actionKeysIn(deck)) {
        total += deck[key];
    }
    return total;
}

/** The +2 and -1 counts that balance these numbers and +1s: { PLUS_2, MINUS_1 }. */
export function balancedStepCards(deck) {
    const minusOnes = Math.max(1, Math.round(countOrdinary(deck) / ORDINARY_CARDS_PER_MINUS_ONE));
    return { PLUS_2: minusOnes * PLUS_TWOS_PER_MINUS_ONE, MINUS_1: minusOnes };
}

/** Whether the deck has no special cards but +2s and -1s, the ones balancedStepCards can put right. */
export function hasOnlyStepCards(deck) {
    return specialCardsIn(deck).every(({ key }) => key === 'PLUS_2' || key === 'MINUS_1' || deck[key] === 0);
}

/**
 * How far a special card moves a pile at `value`. One that completes it moves it to 12 and on to the
 * number the next pile starts at, however much more its sum came to: a ×3 on 7 makes 21, which clears
 * the pile and leaves 9, so 5 + 9.
 */
function distanceMoved(value, { operation, amount }) {
    const result = playResult(value, { operation, amount });
    if (!result.isComplete) {
        return OPERATIONS[operation].apply(value, amount) - value;
    }
    const startOfNextPile = result.value === TOP_NUMBER ? 0 : result.value;
    return TOP_NUMBER - value + startOfNextPile;
}

/** How much further than an ordinary card a special card moves a pile, averaged over every value it can be played on. */
function pullOf(card) {
    // A ± or ×÷ goes the way its player needs, so it has no pull of its own.
    if (choicesOf(card) !== null) {
        return 0;
    }

    const lowest = OPERATIONS[card.operation].fitsEmptyPile ? 0 : 1;
    let moved = 0;
    for (let value = lowest; value < TOP_NUMBER; value += 1) {
        moved += distanceMoved(value, card);
    }
    return moved / (TOP_NUMBER - lowest) - 1;
}

/** How far the special cards take the average move from the usual 1, up or down. */
function driftOf(deck, buildCards) {
    let pull = 0;
    for (const card of specialCardsIn(deck)) {
        pull += pullOf(card) * deck[card.key];
    }
    return pull / buildCards;
}

const STEP_CARD_ADVICE = {
    tooFast: 'Too many +2s for the −1s: piles will fill faster than usual.',
    tooSlow: 'Too many −1s for the +2s: piles will keep sliding back.',
    tooMany: 'More than one card in five is a +2 or −1, so the numbers will hardly matter.',
};
const SPECIAL_CARD_ADVICE = {
    tooFast: 'The special cards move piles forward more than back: piles will fill faster than usual.',
    tooSlow: 'The special cards move piles back more than forward: piles will keep sliding back.',
    tooMany: 'More than one card in five is a special card, so the numbers will hardly matter.',
};

/** What is wrong with the balance of the special cards, as sentences; [] when they are off or fine. */
export function specialCardWarnings({ deck, stepCards }) {
    if (!stepCards) {
        return [];
    }

    // Actions count toward the deck limit but never move a build pile.
    const special = countSpecial(deck);
    const buildCards = countOrdinary(deck) + special;
    if (buildCards === 0) {
        return [];
    }
    const advice = hasOnlyStepCards(deck) ? STEP_CARD_ADVICE : SPECIAL_CARD_ADVICE;
    const drift = driftOf(deck, buildCards);
    const warnings = [];
    if (drift > MAX_DRIFT) {
        warnings.push(advice.tooFast);
    }
    if (drift < -MAX_DRIFT) {
        warnings.push(advice.tooSlow);
    }
    if (special / buildCards > MAX_SPECIAL_SHARE) {
        warnings.push(advice.tooMany);
    }
    return warnings;
}

/** A sentence naming the numbers the deck has none of, or null when it has them all. */
export function missingNumbersWarning(deck) {
    const missing = [];
    for (let number = 1; number <= TOP_NUMBER; number += 1) {
        if (deck[`NUMBER_${number}`] === 0) {
            missing.push(number);
        }
    }
    if (missing.length === 0) {
        return null;
    }
    return `No cards numbered ${missing.join(', ')}: piles can get stuck there.`;
}
