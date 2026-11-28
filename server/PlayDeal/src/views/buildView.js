const { PROPERTY_SETS } = require('../cards/propertySets');
const { currentPhase } = require('../rules/phases');
const { collectionZoneId, collectionSet, isComplete } = require('../rules/collections');

// What one player may see of the game (E2). The view is plain data, safe to send as JSON, and
// shares nothing with the live state, so a client (or test) changing it can't change the game.
//
// Shape:
//   viewerId, hand: [card]      the viewer's own hand ([] for someone who isn't playing)
//   players: [{ id, handCount, bank: [card], collections: [{ id, set, isComplete, cards: [card] }] }]
//   deckCount, active: [card], discard: [card], pending: [{ requestId, cards: [card] }]
//   requests: [{ id, kind, authorId, targetId, sourceCardId, payload, contestable, noChain,
//                status, respondentId }]
//   turn: null | { playerId, hasDrawn, actionsUsed, wantsToEnd, phase }
//   status: { stage, winnerId }, settings
//   definitions: { CARD_KEY: definition } for the cards in this game; propertySets
// where card = { id, key, activeSet }. Card lists run bottom first, so the last card is the top.
//
// The deck and other players' hands are only counted: card ids give cards away, so a hidden
// card's id is never in a view.

// --- Cards ------------------------------------------------------------

// activeSet is the set a property card counts towards (wild cards can be flipped); null for
// cards that aren't properties.
const viewCard = (state, cardId) => {
    const card = state.cards.get(cardId);
    return { id: card.id, key: card.key, activeSet: card.activeSet };
};

// Only for zones everyone may see into.
const viewZone = (state, zoneId) => {
    const cards = [];
    for (const cardId of state.zones.cardsIn(zoneId)) {
        cards.push(viewCard(state, cardId));
    }
    return cards;
};

// --- Players ----------------------------------------------------------

const viewCollection = (state, collectionId) => {
    return {
        id: collectionId,
        set: collectionSet(state, collectionId),
        isComplete: isComplete(state, collectionId),
        cards: viewZone(state, collectionZoneId(collectionId)),
    };
};

// Everything about a player that the whole table sees: their hand is only counted.
const viewPlayer = (state, playerId) => {
    const collections = [];
    for (const collectionId of state.collections.idsOf(playerId)) {
        collections.push(viewCollection(state, collectionId));
    }

    return {
        id: playerId,
        handCount: state.zones.count(`hand:${playerId}`),
        bank: viewZone(state, `bank:${playerId}`),
        collections,
    };
};

// A spectator, or a player id that isn't in the game, has no hand to see.
const viewHandOf = (state, viewerId) => {
    if (!state.players.has(viewerId)) {
        return [];
    }
    return viewZone(state, `hand:${viewerId}`);
};

// --- Requests ---------------------------------------------------------

// Cards a payment has handed over that the author hasn't placed yet, per request.
const viewPendingZones = (state) => {
    const pending = [];
    for (const zoneId of state.zones.zoneIdsOfKind('pending')) {
        const requestId = Number(zoneId.split(':')[1]);
        pending.push({ requestId, cards: viewZone(state, zoneId) });
    }
    return pending;
};

// Every request, closed ones included, oldest first. respondentId is whoever must answer
// next, or null once the request isn't open.
const viewRequest = (request) => {
    return {
        id: request.id,
        kind: request.kind,
        authorId: request.authorId,
        targetId: request.targetId,
        sourceCardId: request.sourceCardId,
        payload: structuredClone(request.payload),
        contestable: request.contestable,
        noChain: [...request.noChain],
        status: request.status,
        respondentId: request.whoMustRespond(),
    };
};

// --- Turn and rules ---------------------------------------------------

// null before the game starts.
const viewTurn = (state) => {
    if (!state.turn) {
        return null;
    }
    return { ...state.turn, phase: currentPhase(state) };
};

// The definitions of the cards this game uses, so the client draws cards from data instead
// of hard-coding them.
const viewDefinitions = (state) => {
    const definitions = {};
    for (const card of state.cards.all()) {
        if (!definitions[card.key]) {
            definitions[card.key] = structuredClone(card.definition);
        }
    }
    return definitions;
};

// --- View -------------------------------------------------------------

// state: the GameState. viewerId: the player to build the view for.
const buildView = (state, viewerId) => {
    const players = [];
    for (const playerId of state.players.ids()) {
        players.push(viewPlayer(state, playerId));
    }

    return {
        viewerId,
        hand: viewHandOf(state, viewerId),
        players,
        deckCount: state.zones.count('deck'),
        active: viewZone(state, 'active'),
        discard: viewZone(state, 'discard'),
        pending: viewPendingZones(state),
        requests: state.requests.all().map(viewRequest),
        turn: viewTurn(state),
        status: { ...state.status },
        settings: { ...state.settings },
        definitions: viewDefinitions(state),
        propertySets: structuredClone(PROPERTY_SETS),
    };
};

module.exports = { buildView };
