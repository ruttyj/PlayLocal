import { Command } from '../protocol/commands.js';
import { Errors } from '../protocol/errors.js';
import { RequestKind } from '../state/Request.js';
import { error } from '@play/core';
import { isPlaying } from '../rules/guards.js';
import { checkForWin } from '../rules/collections.js';
import {
    requestExists,
    requestIsOpen,
    isWhoMustRespond,
    emitRequestChanged,
    closeIfSettled,
} from '../rules/requests.js';
import {
    hasPaymentList,
    cardsArePayable,
    paymentCoversDebt,
    transferPayment,
} from '../rules/payment.js';

const requestIsPayment = (state, command) => {
    const request = state.requests.get(command.requestId);
    if (request.kind !== RequestKind.PAY_VALUE) {
        return error(Errors.BAD_COMMAND, `Request ${request.id} isn't a payment: answer it with giveIn`);
    }
    return null;
};

// After a "No" the author answers, and the author never pays their own request.
// List after isWhoMustRespond.
const senderIsTarget = (state, command) => {
    const request = state.requests.get(command.requestId);
    if (command.playerId !== request.targetId) {
        return error(Errors.BAD_COMMAND, `Answer the "No" on request ${request.id} with sayNo or giveIn`);
    }
    return null;
};

// command: { type: 'pay', playerId, requestId, cardIds }
// The target gives in to a payment request by paying it (D2, D3). cardIds come from the
// target's bank and collections, and may be empty when they have nothing of value. Bank cards
// go to the author's bank; property cards wait in pending:<requestId> for the author to place.
// The request closes at once unless property cards are waiting.
export default {
    type: Command.PAY,

    guards: [
        isPlaying,
        requestExists,
        requestIsOpen,
        isWhoMustRespond,
        requestIsPayment,
        senderIsTarget,
        hasPaymentList,
        cardsArePayable,
        paymentCoversDebt,
    ],

    apply(state, command, events) {
        const request = state.requests.get(command.requestId);
        request.accept();
        transferPayment(state, request, command.cardIds, events);

        // D3: paying with property can break a set, and the win check runs after every move
        // for both players. Neither can win from this move today (paid property waits in the
        // pending zone), but the check keeps holding if paying ever moves cards differently.
        checkForWin(state, request.targetId, events);
        checkForWin(state, request.authorId, events);

        closeIfSettled(state, request);
        emitRequestChanged(request, events);
    },
};
