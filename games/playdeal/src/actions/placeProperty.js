import { Command } from '../protocol/commands.js';
import { Errors } from '../protocol/errors.js';
import { error } from '@play/core';
import { isPlaying } from '../rules/guards.js';
import {
    putInCollection,
    checkForWin,
    targetCollectionIsYours,
    cardFitsTarget,
} from '../rules/collections.js';
import {
    requestExists,
    pendingZoneId,
    emitRequestChanged,
    closeIfSettled,
} from '../rules/requests.js';

const senderIsAuthor = (state, command) => {
    const request = state.requests.get(command.requestId);
    if (command.playerId !== request.authorId) {
        return error(Errors.NOT_YOUR_RESPONSE, `Only player ${request.authorId} places the cards paid for request ${request.id}`);
    }
    return null;
};

const cardIsPending = (state, command) => {
    if (state.zones.whereIs(command.cardId) !== pendingZoneId(command.requestId)) {
        return error(Errors.CARD_NOT_THERE, `Card ${command.cardId} isn't waiting to be placed for request ${command.requestId}`);
    }
    return null;
};

// command: { type: 'placeProperty', playerId, requestId, cardId, collectionId? }
// The author puts a property card they were paid into one of their collections, or a new one
// when collectionId is left out (D3). Free. The request closes once its last card is placed,
// and placing a card can win the game.
export default {
    type: Command.PLACE_PROPERTY,

    guards: [
        isPlaying,
        requestExists,
        senderIsAuthor,
        cardIsPending,
        targetCollectionIsYours,
        cardFitsTarget,
    ],

    apply(state, command, events) {
        const request = state.requests.get(command.requestId);
        putInCollection(state, command.cardId, command.playerId, command.collectionId, events);
        checkForWin(state, command.playerId, events);

        closeIfSettled(state, request);
        emitRequestChanged(request, events);
    },
};
