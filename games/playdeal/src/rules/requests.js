import { Event } from '../protocol/events.js';
import { RequestStatus } from '../state/Request.js';
import { requestGuards } from '@play/core';

// Request rules shared by the actions that open and answer requests (D2). The "No" chain
// itself lives on the Request (@play/core); these functions add the zones and events around it.

// --- Pending zones ----------------------------------------------------

// Property cards paid to the author wait here until the author places them (D3). The zone is
// made when the first property card arrives and removed when the request closes, so most
// requests never have one.
const pendingZoneId = (requestId) => {
    return `pending:${requestId}`;
};

// The ids of the cards still waiting in the request's pending zone; [] when it has none.
const pendingCardIds = (state, requestId) => {
    const zoneId = pendingZoneId(requestId);
    if (!state.zones.hasZone(zoneId)) {
        return [];
    }
    return state.zones.cardsIn(zoneId);
};

// Puts a card in the request's pending zone for the author to place, making the zone if needed.
const moveToPending = (state, requestId, cardId, events) => {
    const zoneId = pendingZoneId(requestId);
    if (!state.zones.hasZone(zoneId)) {
        state.zones.addZone(zoneId);
    }
    state.zones.move(cardId, zoneId, events);
};

// --- Opening and closing ----------------------------------------------

// fields: the Request fields without id (kind, authorId, targetId, sourceCardId, payload,
// contestable). Returns the new Request.
const openRequest = (state, fields, events) => {
    const request = state.requests.create(fields);
    events.emit(Event.REQUEST_OPENED, {
        requestId: request.id,
        kind: request.kind,
        authorId: request.authorId,
        targetId: request.targetId,
        sourceCardId: request.sourceCardId,
        payload: { ...request.payload },
        contestable: request.contestable,
    });
    return request;
};

// Call once a command has finished changing the request, so clients hear about it once with
// its final status.
const emitRequestChanged = (request, events) => {
    events.emit(Event.REQUEST_CHANGED, {
        requestId: request.id,
        status: request.status,
        noChain: [...request.noChain],
    });
};

// An agreed request closes once nothing is left waiting for the author to place. Its empty
// pending zone goes with it.
const closeIfSettled = (state, request) => {
    if (request.status !== RequestStatus.AGREED) {
        return;
    }
    if (pendingCardIds(state, request.id).length > 0) {
        return;
    }

    const zoneId = pendingZoneId(request.id);
    if (state.zones.hasZone(zoneId)) {
        state.zones.removeZone(zoneId);
    }
    request.close();
};

// --- Guards -----------------------------------------------------------

// For commands with { requestId }: @play/core's request guards over state.requests. Each guard
// after requestExists relies on it running first.
const {
    requestExists,
    requestIsOpen,
    isWhoMustRespond,
    requestIsContestable,
} = requestGuards((state) => state.requests);

export {
    pendingZoneId,
    moveToPending,
    openRequest,
    emitRequestChanged,
    closeIfSettled,
    requestExists,
    requestIsOpen,
    isWhoMustRespond,
    requestIsContestable,
};
