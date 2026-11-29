// A PlayDeal player for server tests that reads only a seat's MatchUpdate. It never plays an
// action card, so no request is ever opened and nobody has to answer one: each turn it draws,
// plays property cards (into a collection they fit, else a new one), banks cash and then action
// cards while it has actions left, ends the turn and discards down to the hand limit. That is
// enough to finish a game: properties keep landing until someone completes setsToWin sets.
// Returns null when the seat has nothing to do.

const AMBIGUOUS_SET = 'ambiguous';

// --- Reading cards ------------------------------------------------------

function hasTag(view, card, tag) {
    return view.definitions[card.key].tags.includes(tag);
}

function ownCollections(view) {
    return view.players.find((player) => player.id === view.viewerId).collections;
}

/**
 * Whether the card may go into the collection, the game's cardFits as the view shows it: never
 * a complete one; a super wild goes anywhere else; other cards need an ambiguous collection or
 * one of their active set.
 */
function fitsCollection(view, card, collection) {
    if (collection.isComplete) {
        return false;
    }
    if (hasTag(view, card, 'superWildProperty')) {
        return true;
    }
    return collection.set === AMBIGUOUS_SET || collection.set === card.activeSet;
}

// --- Choosing -----------------------------------------------------------

/**
 * The playProperty command for the best property card in hand, or null when there is none.
 * Ordinary cards go before super wilds, which are worth more once a set has been started.
 */
function choosePropertyPlay(view) {
    const properties = view.hand.filter((card) => hasTag(view, card, 'property'));
    const ordinary = properties.filter((card) => !hasTag(view, card, 'superWildProperty'));
    const superWilds = properties.filter((card) => hasTag(view, card, 'superWildProperty'));

    for (const card of [...ordinary, ...superWilds]) {
        for (const collection of ownCollections(view)) {
            if (fitsCollection(view, card, collection)) {
                return { type: 'playProperty', cardId: card.id, collectionId: collection.id };
            }
        }
    }

    if (properties.length === 0) {
        return null;
    }
    return { type: 'playProperty', cardId: properties[0].id };
}

/** The bankCard command for a cash card, else an action card, or null when neither is held. */
function chooseBanking(view) {
    const bankable = view.hand.filter((card) => hasTag(view, card, 'bankable'));
    const cash = bankable.filter((card) => hasTag(view, card, 'cash'));
    const card = cash[0] ?? bankable[0];
    if (card === undefined) {
        return null;
    }
    return { type: 'bankCard', cardId: card.id };
}

/** Discards down to the hand limit, non-property cards first. */
function chooseDiscards(view) {
    const overLimit = view.hand.length - view.settings.maxHandSize;
    const others = view.hand.filter((card) => !hasTag(view, card, 'property'));
    const properties = view.hand.filter((card) => hasTag(view, card, 'property'));
    const cardIds = [...others, ...properties].slice(0, overLimit).map((card) => card.id);
    return { type: 'discard', cardIds };
}

/** The first move of the action phase that legalActions still allows. */
function chooseActionPhaseMove(view, legalActions) {
    if (legalActions.includes('playProperty')) {
        const play = choosePropertyPlay(view);
        if (play !== null) {
            return play;
        }
    }
    if (legalActions.includes('bankCard')) {
        const banking = chooseBanking(view);
        if (banking !== null) {
            return banking;
        }
    }
    return { type: 'endTurn' };
}

// --- Command ------------------------------------------------------------

export function nextPlayDealCommand(update) {
    const { view, legalActions } = update;
    if (legalActions.length === 0) {
        return null;
    }

    if (legalActions.includes('drawCards')) {
        return { type: 'drawCards' };
    }
    if (legalActions.includes('discard')) {
        return chooseDiscards(view);
    }
    if (legalActions.includes('endTurn')) {
        return chooseActionPhaseMove(view, legalActions);
    }
    throw new Error(`The PlayDeal bot never opens requests, but was offered ${legalActions.join(', ')}`);
}
