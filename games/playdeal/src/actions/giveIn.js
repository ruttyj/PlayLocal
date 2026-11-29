import { Command } from '../protocol/commands.js';
import { Errors } from '../protocol/errors.js';
import { RequestKind, RequestStatus } from '../state/Request.js';
import { error } from '@play/core';
import { isPlaying } from '../rules/guards.js';
import {
    requestExists,
    requestIsOpen,
    isWhoMustRespond,
    emitRequestChanged,
    closeIfSettled,
} from '../rules/requests.js';
import { agreedEffectFor } from '../abilities/index.js';

// The target of a payment gives in by paying, so the cards come with the answer (D2).
// List after isWhoMustRespond.
const targetPaysInstead = (state, command) => {
    const request = state.requests.get(command.requestId);
    const isPayment = request.kind === RequestKind.PAY_VALUE;
    if (isPayment && command.playerId === request.targetId) {
        return error(Errors.BAD_COMMAND, `Answer payment request ${request.id} with pay`);
    }
    return null;
};

// command: { type: 'giveIn', playerId, requestId }
// Whoever must answer the request accepts where the "No" chain stands (D2). The author giving
// in to a "No" cancels the request. The target giving in to a request that isn't a payment
// agrees to it, and the request kind's effect runs (piece 8's steal and swap abilities).
export default {
    type: Command.GIVE_IN,

    guards: [
        isPlaying,
        requestExists,
        requestIsOpen,
        isWhoMustRespond,
        targetPaysInstead,
    ],

    apply(state, command, events) {
        const request = state.requests.get(command.requestId);
        request.accept();

        if (request.status === RequestStatus.AGREED) {
            agreedEffectFor(request.kind)(state, request, events);
            closeIfSettled(state, request);
        }
        emitRequestChanged(request, events);
    },
};
