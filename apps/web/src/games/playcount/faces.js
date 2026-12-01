// PlayCount's card faces for the ui-kit Card (A3 "Ivory framed"). Every number is the same teal,
// with no colour bands by value (an identity rule in the UI decisions); wilds are violet. A wild
// on a build pile shows the number it counts as, with a star in its corner.
//
// A card as the view sends it: { id, key, playedAs? }, where key is 'NUMBER_7' or 'WILD' and
// view.definitions maps each key to { number } or { tags: ['wild'] }.

export const NUMBER_TONE = '#159c90';
export const WILD_TONE = '#6f58ff';
export const TOP_NUMBER = 12;

const STAR = '★';

/** A number card. */
export function numberFace(number) {
    return { tone: NUMBER_TONE, big: String(number), corner: String(number), ariaLabel: String(number) };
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

/** Whether the card is a wild, from its definition (falling back to its key). */
export function isWildCard(card, definitions) {
    const definition = definitions?.[card.key];
    if (definition) {
        return (definition.tags ?? []).includes('wild');
    }
    return card.key === 'WILD';
}

/** The number on a number card, or null for a wild. */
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
    return numberFace(numberOf(card, definitions));
}

/** A build pile's top card: its face plus the pile's 1→12 tick bar. */
export function buildPileFace(card, definitions, value) {
    return { ...faceOf(card, definitions), progress: { at: value, of: TOP_NUMBER } };
}

/** The value a card shows small (opponents' mini discard tiles): '7' or '★'. */
export function shortLabel(card, definitions) {
    if (isWildCard(card, definitions)) {
        return STAR;
    }
    return String(numberOf(card, definitions));
}
