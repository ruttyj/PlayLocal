// PlaySkip's card faces for the ui-kit Card (A3 "Ivory framed"). Numbers are coloured by
// value, from blue at 1 through green and orange to red from 10; wilds are violet. A wild on a
// build pile shows the number it counts as, with a star in its corner; a special card (+2, ×3)
// does the same with its operation and amount.
//
// A card as the view sends it: { id, key, playedAs? }, where key is 'NUMBER_7', 'WILD' or
// 'TIMES_3' and view.definitions maps each key to { number }, { tags: ['wild'] } or
// { tags: ['special'], operation, amount }.
import { OPERATIONS, TOP_NUMBER, parseSpecialKey, specialLabel } from '@play/game-playskip/special-cards';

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
export const WILD_TONE = '#6f58ff';
// Special cards that move a pile on, and those that take it back.
const FORWARD_TONE = '#334155';
const BACK_TONE = '#a21caf';

const STAR = '★';

/** A number card. */
export function numberFace(number) {
    return { tone: NUMBER_TONES[number], big: String(number), corner: String(number), ariaLabel: String(number) };
}

/** A wild: a star in hand, or the number it was played as on a build pile. */
export function wildFace(playedAs = null) {
    if (playedAs === null || playedAs === undefined) {
        return { tone: WILD_TONE, big: STAR, label: 'Wild', ariaLabel: 'Wild' };
    }
    return {
        tone: WILD_TONE,
        big: String(playedAs),
        corner: STAR,
        label: 'Wild',
        ariaLabel: `Wild, played as ${playedAs}`,
    };
}

/** A special card's { operation, amount } from its definition (falling back to its key), or null for any other card. */
export function specialOf(card, definitions) {
    const definition = definitions?.[card.key];
    if (definition) {
        return definition.operation ? definition : null;
    }
    return parseSpecialKey(card.key);
}

/** A special card: '×3' in hand, or the number it took the pile to on a build pile. */
export function specialFace({ operation, amount }, playedAs = null) {
    const label = specialLabel({ operation, amount });
    const { apply, fitsEmptyPile } = OPERATIONS[operation];
    // Tried on a full pile, where every operation shows which way it goes.
    const movesOn = apply(TOP_NUMBER, amount) >= TOP_NUMBER;
    const tone = movesOn ? FORWARD_TONE : BACK_TONE;
    if (playedAs === null) {
        // An empty pile shows a 0 on the table.
        const goesOn = fitsEmptyPile ? 'Any pile' : 'Not on 0';
        return { tone, big: label, corner: label, label: goesOn, ariaLabel: label };
    }
    return { tone, big: String(playedAs), corner: label, ariaLabel: `${label}, played as ${playedAs}` };
}

/** Whether the card is a wild, from its definition (falling back to its key). */
export function isWildCard(card, definitions) {
    const definition = definitions?.[card.key];
    if (definition) {
        return (definition.tags ?? []).includes('wild');
    }
    return card.key === 'WILD';
}

/** The number on a number card, or null for a wild or a special card. */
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
    if (isWildCard(card, definitions)) {
        return wildFace(card.playedAs);
    }
    const special = specialOf(card, definitions);
    if (special !== null) {
        return specialFace(special, card.playedAs);
    }
    return numberFace(numberOf(card, definitions));
}

/** A card in a discard cascade: a wild gets a corner star, so it still shows with a card on top. */
export function cascadeFace(card, definitions) {
    const face = faceOf(card, definitions);
    return { ...face, corner: face.corner ?? STAR };
}

/** A build pile's top card: its face plus the pile's 1→12 tick bar. */
export function buildPileFace(card, definitions, value) {
    return { ...faceOf(card, definitions), progress: { at: value, of: TOP_NUMBER } };
}

/** The value a card shows small (opponents' mini discard tiles): '7', '★' or '+2'. */
export function shortLabel(card, definitions) {
    if (isWildCard(card, definitions)) {
        return STAR;
    }
    const special = specialOf(card, definitions);
    if (special !== null) {
        return specialLabel(special);
    }
    return String(numberOf(card, definitions));
}

/** The card in a sentence, after 'the': '7', 'wild' or '+2', and 'card' for one this viewer never saw. */
export function cardWord(card, definitions) {
    if (!card) {
        return 'card';
    }
    if (isWildCard(card, definitions)) {
        return 'wild';
    }
    return shortLabel(card, definitions);
}
