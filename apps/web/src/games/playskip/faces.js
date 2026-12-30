// PlaySkip's card faces for the ui-kit Card (A3 "Ivory framed"). Numbers are coloured by
// value, from blue at 1 through green and orange to red from 10. A special card (+1, ×3) on a
// build pile shows the number it counts as, with its operation and amount in its corner.
//
// A card as the view sends it: { id, key, playedAs? }, where key is 'NUMBER_7' or 'TIMES_3' and
// view.definitions maps each key to { number } or { tags: ['special'], operation, amount }.
import { ACTION_CARDS, OPERATIONS, TOP_NUMBER, parseSpecialKey, specialLabel } from '@play/game-playskip/special-cards';
import { drawnLabel, spokenLabel } from './SpecialLabel.jsx';

// Dark enough to read on the ivory paper, which is why 7 and 8 are ochres rather than yellows.
const NUMBER_TONES = {
    1: '#1d4ed8',
    2: '#0b72c4',
    3: '#0a7f9c',
    4: '#0b8273',
    5: '#15803d',
    6: '#4d7c0f',
    7: '#857000',
    8: '#b26a00',
    9: '#cc5200',
    10: '#dc2626',
    11: '#b3123a',
    12: '#7a0c1e',
};
// Special cards that move a pile on, those that take it back, and those that do whichever their
// player chooses.
const FORWARD_TONE = '#334155';
const BACK_TONE = '#a21caf';
const EITHER_TONE = '#6d28d9';

/** A number card. */
export function numberFace(number) {
    return { tone: NUMBER_TONES[number], big: String(number), corner: String(number), ariaLabel: String(number) };
}

/** A special card's { operation, amount } from its definition (falling back to its key), or null for any other card. */
function specialOf(card, definitions) {
    const definition = definitions?.[card.key];
    if (definition) {
        return definition.operation ? definition : null;
    }
    return parseSpecialKey(card.key);
}

function specialTone({ operation, amount }) {
    const { apply, choices } = OPERATIONS[operation];
    if (choices) {
        return EITHER_TONE;
    }
    // Tried on a full pile, where every operation shows which way it goes.
    const movesOn = apply(TOP_NUMBER, amount) >= TOP_NUMBER;
    return movesOn ? FORWARD_TONE : BACK_TONE;
}

/** A special card: '×3' in hand, or the number it took the pile to on a build pile. */
export function specialFace({ operation, amount }, playedAs = null, pileLabel = 'Any pile') {
    const label = drawnLabel({ operation, amount });
    const spoken = spokenLabel({ operation, amount });
    const tone = specialTone({ operation, amount });
    if (playedAs === null) {
        // An empty pile shows a 0 on the table.
        const goesOn = OPERATIONS[operation].fitsEmptyPile ? pileLabel : 'Not on 0';
        return { tone, big: label, corner: label, label: goesOn, ariaLabel: spoken };
    }
    return { tone, big: String(playedAs), corner: label, ariaLabel: `${spoken}, played as ${playedAs}` };
}

/** The number on a number card, or null for a special card. */
export function numberOf(card, definitions) {
    const definition = definitions?.[card.key];
    if (definition && Number.isInteger(definition.number)) {
        return definition.number;
    }
    const match = /^NUMBER_(\d+)$/.exec(card.key ?? '');
    if (match) {
        return Number(match[1]);
    }
    return null;
}

/** The face for a card from the view; null (face down) when there is no card. */
export function faceOf(card, definitions) {
    if (!card) {
        return null;
    }
    if (Object.hasOwn(ACTION_CARDS, card.key)) {
        const { symbol, label } = ACTION_CARDS[card.key];
        return { tone: '#5b35b5', band: 'Action', big: symbol, label, ariaLabel: label };
    }
    const special = specialOf(card, definitions);
    if (special !== null) {
        const pileLabel = definitions?.SWAP ? 'Build pile' : 'Any pile';
        return specialFace(special, card.playedAs, pileLabel);
    }
    return numberFace(numberOf(card, definitions));
}

/** A build pile's top card: its face plus the pile's 1→12 tick bar. */
export function buildPileFace(card, definitions, value) {
    return { ...faceOf(card, definitions), progress: { at: value, of: TOP_NUMBER } };
}

/** A card's value as text: '7' or '+2'. */
export function shortLabel(card, definitions) {
    if (Object.hasOwn(ACTION_CARDS, card.key)) {
        return ACTION_CARDS[card.key].symbol;
    }
    const special = specialOf(card, definitions);
    if (special !== null) {
        return specialLabel(special);
    }
    return String(numberOf(card, definitions));
}

/** The value a card shows small, on an opponent's mini discard tile or under the deck chart: shortLabel, with a ×÷ drawn. */
export function tileLabel(card, definitions) {
    const special = specialOf(card, definitions);
    if (special !== null) {
        return drawnLabel(special);
    }
    return shortLabel(card, definitions);
}

/** The card in a sentence, after 'the': '7' or '+2', and 'card' for one this viewer never saw. */
export function cardWord(card, definitions) {
    if (!card) {
        return 'card';
    }
    return ACTION_CARDS[card.key]?.label ?? shortLabel(card, definitions);
}
