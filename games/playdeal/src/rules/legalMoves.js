import { makeMove } from '@play/core';
import { Command } from '../protocol/commands.js';
import { Stage } from '../protocol/stages.js';
import { RequestStatus } from '../state/Request.js';
import { abilityFor } from '../abilities/index.js';
import { Phase, currentPhase, cardsOverHandLimit } from './phases.js';
import {
    collectionZoneId,
    collectionOfCard,
    isSuperWild,
    isBuilding,
    cardFits,
    whyBuildingDoesntFit,
} from './collections.js';
import { payableCardIds, suggestPayment } from './payment.js';
import { pendingZoneId } from './requests.js';
import { answersTo } from './legalActions.js';

// Every move a player may make now (the definition's legalMoves; Move in @play/core's
// defineGame.js). Each move's command is one dispatch accepts as it stands; the spots say what
// the player selects (source) and then taps (targets), for "select a card, then tap where it
// goes" (UI decision G1). Spots: a zone (bank:2, collection:7, discard, pending:3), a card in
// it, a player, or a client-drawn area: 'play' (the centre, for an action card aimed at
// nobody or everyone) and 'newCollection' (a new collection of the player's own).
//
// Two commands take a set of cards the player chooses: pay and discard. Their moves carry a
// suggested choice in the command and describe the rest as picks (see payMove, discardMove).
// Rent Hikes, played with a rent card, are a pick on the rent move.

const NEW_COLLECTION = { area: 'newCollection' };

// --- Spots ------------------------------------------------------------

const handSpot = (playerId, cardId) => {
    return { zoneId: `hand:${playerId}`, cardId };
};

// Where a card on the player's table is: a collection or a pending zone.
const tableSpot = (state, cardId) => {
    return { zoneId: state.zones.whereIs(cardId), cardId };
};

// The player's collections the property card fits, as targets, then a new collection. Each
// entry is { collectionId, target }; collectionId is null for a new one.
const propertyDestinations = (state, playerId, cardId) => {
    const destinations = [];
    for (const collectionId of state.collections.idsOf(playerId)) {
        if (cardFits(state, cardId, collectionId)) {
            destinations.push({ collectionId, target: { zoneId: collectionZoneId(collectionId) } });
        }
    }
    destinations.push({ collectionId: null, target: NEW_COLLECTION });
    return destinations;
};

// A command with collectionId only when it names an existing collection: leaving it out asks
// for a new one.
const withCollection = (command, collectionId) => {
    if (collectionId === null) {
        return command;
    }
    return { ...command, collectionId };
};

// --- Cards in the player's hand and on their table ---------------------

const handCardIds = (state, playerId) => {
    return state.zones.cardsIn(`hand:${playerId}`);
};

const handCardsWithTag = (state, playerId, tag) => {
    return handCardIds(state, playerId).filter(cardId => state.cards.get(cardId).hasTag(tag));
};

// The cards in the player's collections, collection by collection.
const collectionCardIds = (state, playerId) => {
    const cardIds = [];
    for (const collectionId of state.collections.idsOf(playerId)) {
        cardIds.push(...state.zones.cardsIn(collectionZoneId(collectionId)));
    }
    return cardIds;
};

// --- Draw and discard -------------------------------------------------

const drawMove = (playerId) => {
    return makeMove({ command: { type: Command.DRAW_CARDS, playerId }, label: 'Draw' });
};

// The player picks which cards to discard: one up to as many as they are over the hand limit
// (discarding fewer leaves them in the discard phase). The command suggests the first cards in
// hand, enough to reach the limit.
const discardMove = (state, playerId) => {
    const handIds = handCardIds(state, playerId);
    const overLimit = cardsOverHandLimit(state, playerId);
    return makeMove({
        command: { type: Command.DISCARD, playerId, cardIds: handIds.slice(0, overLimit) },
        label: 'Discard',
        targets: [{ zoneId: 'discard' }],
        picks: [{ field: 'cardIds', kind: 'cards', options: [...handIds], min: 1, max: overLimit }],
    });
};

// --- Action phase: cards from the hand --------------------------------

const bankMoves = (state, playerId) => {
    const moves = [];
    for (const cardId of handCardsWithTag(state, playerId, 'bankable')) {
        moves.push(makeMove({
            command: { type: Command.BANK_CARD, playerId, cardId },
            label: 'Bank',
            source: handSpot(playerId, cardId),
            targets: [{ zoneId: `bank:${playerId}` }],
        }));
    }
    return moves;
};

const playPropertyMoves = (state, playerId) => {
    const moves = [];
    for (const cardId of handCardsWithTag(state, playerId, 'property')) {
        for (const { collectionId, target } of propertyDestinations(state, playerId, cardId)) {
            moves.push(makeMove({
                command: withCollection({ type: Command.PLAY_PROPERTY, playerId, cardId }, collectionId),
                label: 'Play',
                source: handSpot(playerId, cardId),
                targets: [target],
            }));
        }
    }
    return moves;
};

const addBuildingMoves = (state, playerId) => {
    const buildingIds = handCardIds(state, playerId).filter(cardId => isBuilding(state.cards.get(cardId)));
    const moves = [];
    for (const cardId of buildingIds) {
        const building = state.cards.get(cardId);
        for (const collectionId of state.collections.idsOf(playerId)) {
            if (whyBuildingDoesntFit(state, building, collectionId) !== null) {
                continue;
            }
            moves.push(makeMove({
                command: { type: Command.ADD_BUILDING, playerId, cardId, collectionId },
                label: 'Build',
                source: handSpot(playerId, cardId),
                targets: [{ zoneId: collectionZoneId(collectionId) }],
            }));
        }
    }
    return moves;
};

// --- Action phase: action cards ---------------------------------------

// Rent Hikes the player may add to a card that takes augments, as the picks of its move: each
// one costs an action of its own, so only as many as the actions left after the card itself.
// undefined (the move has no picks) when there is nothing to add.
const augmentPicks = (state, playerId, ability) => {
    if (!ability.augmentTag) {
        return undefined;
    }

    const options = handCardsWithTag(state, playerId, ability.augmentTag);
    const actionsLeftAfterCard = state.settings.actionsPerTurn - state.turn.actionsUsed - 1;
    const max = Math.min(options.length, actionsLeftAfterCard);
    if (max <= 0) {
        return undefined;
    }
    return [{ field: 'augmentCardIds', kind: 'cards', options, min: 0, max }];
};

// One move per way the ability can be played (its moveOptions), the card as source.
const playActionMoves = (state, playerId) => {
    const moves = [];
    for (const cardId of handCardIds(state, playerId)) {
        const card = state.cards.get(cardId);
        const ability = abilityFor(card);
        if (!ability) {
            continue;
        }

        const picks = augmentPicks(state, playerId, ability);
        for (const { fields, targets } of ability.moveOptions(state, playerId, card)) {
            moves.push(makeMove({
                command: { type: Command.PLAY_ACTION, playerId, cardId, ...fields },
                label: 'Play',
                source: handSpot(playerId, cardId),
                targets,
                picks,
            }));
        }
    }
    return moves;
};

// --- Action phase: free moves -----------------------------------------

// A property card moves to another of the player's collections it fits, or to a new one.
// A new collection is left out for a card already alone in its collection: it would only
// swap one collection for another.
const movePropertyMoves = (state, playerId) => {
    const moves = [];
    for (const cardId of collectionCardIds(state, playerId)) {
        if (!state.cards.get(cardId).hasTag('property')) {
            continue;
        }

        const fromCollectionId = collectionOfCard(state, cardId);
        const isAlone = state.zones.count(collectionZoneId(fromCollectionId)) === 1;
        for (const { collectionId, target } of propertyDestinations(state, playerId, cardId)) {
            const isSameCollection = collectionId === fromCollectionId;
            const isPointlessNewCollection = collectionId === null && isAlone;
            if (isSameCollection || isPointlessNewCollection) {
                continue;
            }
            moves.push(makeMove({
                command: withCollection({ type: Command.MOVE_PROPERTY, playerId, cardId }, collectionId),
                label: 'Move',
                source: tableSpot(state, cardId),
                targets: [target],
            }));
        }
    }
    return moves;
};

// A wild in the hand, or alone in one of the player's collections, flips in place. The super
// wild has no set of its own to flip.
const flipWildMoves = (state, playerId) => {
    const handIds = handCardIds(state, playerId);
    const moves = [];
    for (const cardId of [...handIds, ...collectionCardIds(state, playerId)]) {
        const card = state.cards.get(cardId);
        if (!card.hasTag('wildProperty') || isSuperWild(card)) {
            continue;
        }

        const isInHand = handIds.includes(cardId);
        const isAloneInCollection = !isInHand
            && state.zones.count(state.zones.whereIs(cardId)) === 1;
        if (!isInHand && !isAloneInCollection) {
            continue;
        }

        let source = tableSpot(state, cardId);
        if (isInHand) {
            source = handSpot(playerId, cardId);
        }
        moves.push(makeMove({ command: { type: Command.FLIP_WILD, playerId, cardId }, label: 'Flip', source }));
    }
    return moves;
};

// In the order the action phase lists its commands. The moves that cost an action are left
// out once the turn's actions are used.
const actionPhaseMoves = (state, playerId) => {
    const hasActionsLeft = state.turn.actionsUsed < state.settings.actionsPerTurn;
    const moves = [];
    if (hasActionsLeft) {
        moves.push(...bankMoves(state, playerId), ...playPropertyMoves(state, playerId));
    }
    moves.push(...movePropertyMoves(state, playerId), ...flipWildMoves(state, playerId));
    if (hasActionsLeft) {
        moves.push(...playActionMoves(state, playerId), ...addBuildingMoves(state, playerId));
    }
    moves.push(makeMove({ command: { type: Command.END_TURN, playerId }, label: 'End turn' }));
    return moves;
};

// --- Responses --------------------------------------------------------

// The target of a payment picks cards from their bank and collections. The command suggests a
// payment (suggestPayment) the client can pre-select. The pick's minValue rule is checkPayment:
// the picked cards' values must total at least minValue, or be every option when those total
// less; and no picked card may be spare (the others already covering minValue).
const payMove = (state, request, playerId) => {
    const amount = request.payload.amount;
    const options = payableCardIds(state, playerId);
    return makeMove({
        command: { type: Command.PAY, playerId, requestId: request.id, cardIds: suggestPayment(state, playerId, amount) },
        label: 'Pay',
        requestId: request.id,
        targets: [{ playerId: request.authorId, zoneId: `bank:${request.authorId}` }],
        picks: [{ field: 'cardIds', kind: 'cards', options, min: 0, max: options.length, minValue: amount }],
    });
};

// A "No" from the hand against the request: one move per "No" card held.
const sayNoMoves = (state, request, playerId) => {
    const moves = [];
    for (const cardId of handCardsWithTag(state, playerId, 'declineRequest')) {
        moves.push(makeMove({
            command: { type: Command.SAY_NO, playerId, requestId: request.id, cardId },
            label: 'Nope',
            source: handSpot(playerId, cardId),
            requestId: request.id,
        }));
    }
    return moves;
};

const giveInMove = (request, playerId) => {
    return makeMove({
        command: { type: Command.GIVE_IN, playerId, requestId: request.id },
        label: 'Accept',
        requestId: request.id,
    });
};

// How the player answers a request waiting on them: the same answers legalActions offers.
const answerMoves = (state, request, playerId) => {
    const moves = [];
    for (const type of answersTo(state, request, playerId)) {
        if (type === Command.SAY_NO) {
            moves.push(...sayNoMoves(state, request, playerId));
        } else if (type === Command.PAY) {
            moves.push(payMove(state, request, playerId));
        } else {
            moves.push(giveInMove(request, playerId));
        }
    }
    return moves;
};

// The author of an agreed request places each card waiting in its pending zone.
const placePropertyMoves = (state, request, playerId) => {
    const zoneId = pendingZoneId(request.id);
    const isAuthorsToPlace = request.status === RequestStatus.AGREED
        && request.authorId === playerId
        && state.zones.hasZone(zoneId);
    if (!isAuthorsToPlace) {
        return [];
    }

    const moves = [];
    for (const cardId of state.zones.cardsIn(zoneId)) {
        for (const { collectionId, target } of propertyDestinations(state, playerId, cardId)) {
            const command = { type: Command.PLACE_PROPERTY, playerId, requestId: request.id, cardId };
            moves.push(makeMove({
                command: withCollection(command, collectionId),
                label: 'Place',
                source: { zoneId, cardId },
                targets: [target],
                requestId: request.id,
            }));
        }
    }
    return moves;
};

const responseMoves = (state, playerId) => {
    const moves = [];
    for (const request of state.requests.all()) {
        if (request.whoMustRespond() === playerId) {
            moves.push(...answerMoves(state, request, playerId));
        }
        moves.push(...placePropertyMoves(state, request, playerId));
    }
    return moves;
};

// --- Legal moves ------------------------------------------------------

// Nothing before the game starts or after it ends. In the responses phase anyone may have
// something to answer; otherwise only the turn owner moves.
const legalMoves = (state, playerId) => {
    if (state.status.stage !== Stage.PLAYING) {
        return [];
    }

    const phase = currentPhase(state);
    if (phase === Phase.RESPONSES) {
        return responseMoves(state, playerId);
    }
    if (state.turn.playerId !== playerId) {
        return [];
    }

    if (phase === Phase.DRAW) {
        return [drawMove(playerId)];
    }
    if (phase === Phase.DISCARD) {
        return [discardMove(state, playerId)];
    }
    return actionPhaseMoves(state, playerId);
};

export { legalMoves };
