// Advice on the host's deck: what is off balance, and the step card counts that would put it
// right. Pure, so it is tested without React. The server refuses only decks that can't be dealt;
// anything else is the host's choice, so these are warnings.
//
// An ordinary card moves a build pile on by 1. A +2 runs one ahead of that and a -1 falls two
// behind, so two +2s for every -1 keep the average move at 1 and piles complete at the usual pace.
import { TOP_NUMBER } from './faces.js';

const PLUS_TWOS_PER_MINUS_ONE = 2;
// One -1 for this many ordinary cards, so with its two +2s the step cards are a tenth of the deck.
const ORDINARY_CARDS_PER_MINUS_ONE = 27;
// How far the average move may be from 1 before the host is told.
const MAX_DRIFT = 0.05;
// Step cards fit anywhere, so past this share of the deck the numbers hardly matter.
const MAX_STEP_SHARE = 0.2;

function countOrdinary(deck) {
    let count = deck.WILD;
    for (let number = 1; number <= TOP_NUMBER; number += 1) {
        count += deck[`NUMBER_${number}`];
    }
    return count;
}

/** How many cards are dealt from: the step cards count only when they are on. */
export function deckSize({ deck, stepCards }) {
    const ordinary = countOrdinary(deck);
    return stepCards ? ordinary + deck.PLUS_2 + deck.MINUS_1 : ordinary;
}

/** The step card counts that balance these numbers and wilds: { PLUS_2, MINUS_1 }. */
export function balancedStepCards(deck) {
    const minusOnes = Math.max(1, Math.round(countOrdinary(deck) / ORDINARY_CARDS_PER_MINUS_ONE));
    return { PLUS_2: minusOnes * PLUS_TWOS_PER_MINUS_ONE, MINUS_1: minusOnes };
}

/** What is wrong with the balance of the step cards, as sentences; [] when they are off or fine. */
export function stepCardWarnings({ deck, stepCards }) {
    if (!stepCards) {
        return [];
    }

    const size = deckSize({ deck, stepCards });
    const drift = (deck.PLUS_2 - PLUS_TWOS_PER_MINUS_ONE * deck.MINUS_1) / size;
    const warnings = [];
    if (drift > MAX_DRIFT) {
        warnings.push('Too many +2s for the −1s: piles will fill faster than usual.');
    }
    if (drift < -MAX_DRIFT) {
        warnings.push('Too many −1s for the +2s: piles will keep sliding back.');
    }
    if ((deck.PLUS_2 + deck.MINUS_1) / size > MAX_STEP_SHARE) {
        warnings.push('More than one card in five is a +2 or −1, so the numbers will hardly matter.');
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
