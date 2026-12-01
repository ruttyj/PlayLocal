import { PROPERTY_SETS } from '../cards/propertySets.js';
import { currentPhase } from '../rules/phases.js';
import { answersTo } from '../rules/legalActions.js';
import { zoneLayout } from '../state/zones.js';
import { collectionZoneId, collectionSet, isComplete } from '../rules/collections.js';

// What one player may see of the game (E2). The view is plain data, safe to send as JSON, and
// shares nothing with the live state, so a client (or test) changing it can't change the game.
//
// Shape:
//   viewerId, hand: [card]      the viewer's own hand ([] for someone who isn't playing)
//   players: [{ id, handCount, bank: [card], collections: [{ id, set, isComplete, cards: [card] }] }]
//   deckCount, active: [card], discard: [card], pending: [{ requestId, cards: [card] }]
//   requests: [{ id, kind, authorId, targetId, sourceCardId, payload, contestable, noChain,
//                status, respondentId, allowedResponses }]   allowedResponses: the command
//                types the viewer may answer with, [] unless it waits on the viewer
//   turn: null | { playerId, hasDrawn, actionsUsed, wantsToEnd, phase }
//   status: { stage, winnerId }, settings
//   definitions: { CARD_KEY: definition } for the cards in this game; propertySets
// where card = { id, key, activeSet }. Card lists run bottom first, so the last card is the top.
//
// The deck and other players' hands are only counted: card ids give cards away, so a hidden
// card's id is never in a view.

// --- Zones ------------------------------------------------------------

// Who sees into which zone is declared once, in the zone layout (state/zones.js); these read it.
// A card shows as { id, key, activeSet } (@play/core's viewCard: id, key and the card's state).

// The cards of a zone the viewer sees into; only for those zones.
const visibleCards = (state, zoneId, viewerId) => {
    return zoneLayout.viewZone(state, zoneId, viewerId).cards;
};

const cardCount = (state, zoneId, viewerId) => {
    return zoneLayout.viewZone(state, zoneId, viewerId).count;
};

// --- Players ----------------------------------------------------------

const viewCollection = (state, collectionId, viewerId) => {
    return {
        id: collectionId,
        set: collectionSet(state, collectionId),
        isComplete: isComplete(state, collectionId),
        cards: visibleCards(state, collectionZoneId(collectionId), viewerId),
    };
};

// Everything about a player that the whole table sees: their hand is only counted.
const viewPlayer = (state, playerId, viewerId) => {
    const collections = [];
    for (const collectionId of state.collections.idsOf(playerId)) {
        collections.push(viewCollection(state, collectionId, viewerId));
    }

    return {
        id: playerId,
        handCount: cardCount(state, `hand:${playerId}`, viewerId),
        bank: visibleCards(state, `bank:${playerId}`, viewerId),
        collections,
    };
};

// A spectator, or a player id that isn't in the game, has no hand to see.
const viewHandOf = (state, viewerId) => {
    if (!state.players.has(viewerId)) {
        return [];
    }
    return visibleCards(state, `hand:${viewerId}`, viewerId);
};

// --- Requests ---------------------------------------------------------

// Cards a payment has handed over that the author hasn't placed yet, per request.
const viewPendingZones = (state, viewerId) => {
    const pending = [];
    for (const zoneId of state.zones.zoneIdsOfKind('pending')) {
        const requestId = Number(zoneId.split(':')[1]);
        pending.push({ requestId, cards: visibleCards(state, zoneId, viewerId) });
    }
    return pending;
};

// The command types the viewer may answer the request with: [] unless the request is waiting
// on them. Only the respondent's own view lists sayNo, as it shows they hold a "No".
const allowedResponsesFor = (state, request, viewerId) => {
    if (request.whoMustRespond() !== viewerId) {
        return [];
    }
    return answersTo(state, request, viewerId);
};

// Every request, closed ones included, oldest first. respondentId is whoever must answer
// next, or null once the request isn't open.
const viewRequest = (state, request, viewerId) => {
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
        allowedResponses: allowedResponsesFor(state, request, viewerId),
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

// --- View -------------------------------------------------------------

// state: the GameState. viewerId: the player to build the view for.
const buildView = (state, viewerId) => {
    const players = [];
    for (const playerId of state.players.ids()) {
        players.push(viewPlayer(state, playerId, viewerId));
    }

    return {
        viewerId,
        hand: viewHandOf(state, viewerId),
        players,
        deckCount: cardCount(state, 'deck', viewerId),
        active: visibleCards(state, 'active', viewerId),
        discard: visibleCards(state, 'discard', viewerId),
        pending: viewPendingZones(state, viewerId),
        requests: state.requests.all().map(request => viewRequest(state, request, viewerId)),
        turn: viewTurn(state),
        status: { ...state.status },
        settings: { ...state.settings },
        definitions: state.cards.definitionsInPlay(),
        propertySets: structuredClone(PROPERTY_SETS),
    };
};

export { buildView };
