// A PlaySkip player for server tests, the same strategy as games/playskip/tests/bot.js but
// reading only a seat's MatchUpdate: it plays the first card that fits a build pile (stock top,
// then discard pile tops, then hand; numbers before wilds), else discards its highest hand
// card, else ends its turn. Returns null when it isn't the seat's turn, or the match is over.

const DISCARD_PILE_COUNT = 4;

// --- Choosing ---------------------------------------------------------

/** The number a card counts as, or null for a wild. */
function numberOf(view, card) {
    const definition = view.definitions[card.key];
    if (definition.number === undefined) {
        return null;
    }
    return definition.number;
}

/** The cards the player may play, stock first. */
function playableCards(view) {
    const { viewerId, zones } = view;
    const cards = [];

    const stockTop = zones[`stock:${viewerId}`].top;
    if (stockTop !== null) {
        cards.push(stockTop);
    }
    for (let pile = 1; pile <= DISCARD_PILE_COUNT; pile += 1) {
        const discardCards = zones[`discard:${viewerId}:${pile}`].cards;
        if (discardCards.length > 0) {
            cards.push(discardCards[discardCards.length - 1]);
        }
    }
    cards.push(...zones[`hand:${viewerId}`].cards);
    return cards;
}

/**
 * Whether the card goes on the build pile: a number when it is the one needed, × and ÷ when the
 * pile isn't empty, and any other card always.
 */
function fitsPile(view, card, pile) {
    const number = numberOf(view, card);
    if (number !== null) {
        return number === pile.needs;
    }
    const { operation } = view.definitions[card.key];
    const isTimesOrDivide = operation === 'TIMES' || operation === 'DIVIDE';
    return !isTimesOrDivide || pile.value > 0;
}

/** The first build pile the card fits, or null. */
function buildPileFor(view, card) {
    for (const pile of view.buildPiles) {
        if (fitsPile(view, card, pile)) {
            return pile.buildPile;
        }
    }
    return null;
}

/** { cardId, buildPile } for the next play, or null when nothing fits. */
function choosePlay(view) {
    const cards = playableCards(view);
    const numbers = cards.filter((card) => numberOf(view, card) !== null);
    const wilds = cards.filter((card) => numberOf(view, card) === null);

    for (const card of [...numbers, ...wilds]) {
        const buildPile = buildPileFor(view, card);
        if (buildPile !== null) {
            return { cardId: card.id, buildPile };
        }
    }
    return null;
}

/** The hand card to discard: the highest number, a wild only when nothing else is left. */
function chooseDiscard(view) {
    let best = null;
    let bestRank = -1;
    for (const card of view.zones[`hand:${view.viewerId}`].cards) {
        const rank = numberOf(view, card) ?? 0;
        if (rank > bestRank) {
            best = card;
            bestRank = rank;
        }
    }
    return best;
}

// --- Command ----------------------------------------------------------

export function nextPlaySkipCommand(update) {
    const { view, legalActions, commandCount } = update;
    // A seat asked to approve an undo has moves too, but not its turn.
    const isOnTurn = view.turn.playerId === view.viewerId;
    if (!isOnTurn || legalActions.length === 0) {
        return null;
    }

    if (legalActions.includes('playCard')) {
        const play = choosePlay(view);
        if (play === null) {
            throw new Error('legalActions offers playCard, but nothing in the view fits');
        }
        return { type: 'playCard', ...play };
    }

    if (legalActions.includes('discard')) {
        // Spreads discards over the four piles so no single pile buries everything.
        const discardPile = (commandCount % DISCARD_PILE_COUNT) + 1;
        return { type: 'discard', cardId: chooseDiscard(view).id, discardPile };
    }
    return { type: 'endTurn' };
}
