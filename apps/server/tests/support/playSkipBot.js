// A PlaySkip player for server tests, the same strategy as games/playskip/tests/bot.js but
// reading only a seat's MatchUpdate: it plays the first card that fits a build pile (stock top,
// then discard pile tops, then hand; numbers before special cards), else discards its highest hand
// card, else ends its turn. Returns null when it isn't the seat's turn, or the match is over.

const DISCARD_PILE_COUNT = 4;

// --- Choosing ---------------------------------------------------------

/** The number a card counts as, or null for a special card. */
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
 * Whether the card goes on the build pile: a number when it is the one needed, ×, ÷ and ×÷ when the
 * pile isn't empty, and any other card always.
 */
function fitsPile(view, card, pile) {
    const number = numberOf(view, card);
    if (number !== null) {
        return number === pile.needs;
    }
    const { operation } = view.definitions[card.key];
    const needsCards = ['TIMES', 'DIVIDE', 'TIMES_OR_DIVIDE'].includes(operation);
    return !needsCards || pile.value > 0;
}

/** The first build pile the card fits, as the view shows it, or null. */
function buildPileFor(view, card) {
    for (const pile of view.buildPiles) {
        if (fitsPile(view, card, pile)) {
            return pile;
        }
    }
    return null;
}

/**
 * For each card with a choice, how it is played: on from an even number and back from an odd one, so
 * that a match has both.
 */
const CHOICES = {
    PLUS_OR_MINUS: { onEven: 'PLUS', onOdd: 'MINUS' },
    TIMES_OR_DIVIDE: { onEven: 'TIMES', onOdd: 'DIVIDE' },
};

/** { cardId, buildPile } to play the card on the pile, with an operation for a card with a choice. */
function playOnto(view, card, { buildPile, value }) {
    const play = { cardId: card.id, buildPile };
    const choice = CHOICES[view.definitions[card.key].operation];
    if (choice) {
        play.operation = value % 2 === 0 ? choice.onEven : choice.onOdd;
    }
    return play;
}

/** The next play (see playOnto), or null when nothing fits. */
function choosePlay(view) {
    const cards = playableCards(view);
    const numbers = cards.filter((card) => numberOf(view, card) !== null);
    const specials = cards.filter((card) => numberOf(view, card) === null);

    for (const card of [...numbers, ...specials]) {
        const pile = buildPileFor(view, card);
        if (pile !== null) {
            return playOnto(view, card, pile);
        }
    }
    return null;
}

/** The hand card to discard: the highest number, a special card only when nothing else is left. */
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
