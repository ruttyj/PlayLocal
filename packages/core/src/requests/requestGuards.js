import { error } from '../rules/result.js';
import { CoreErrors } from '../protocol/errors.js';
import { RequestStatus } from './Request.js';

// Guards for commands that answer a request: { requestId, ... }. requestsOf(state) finds the
// game's RequestStore. Each guard after requestExists relies on it running first, so list them
// in this order:
//
//   const { requestExists, requestIsOpen, isWhoMustRespond, requestIsContestable } =
//       requestGuards(state => state.requests);
//   guards: [requestExists, requestIsOpen, isWhoMustRespond, ...]
const requestGuards = (requestsOf) => {
    const requestOf = (state, command) => {
        return requestsOf(state).get(command.requestId);
    };

    const requestExists = (state, command) => {
        if (!requestsOf(state).has(command.requestId)) {
            return error(CoreErrors.BAD_TARGET, `There is no request ${command.requestId}`);
        }
        return null;
    };

    const requestIsOpen = (state, command) => {
        const request = requestOf(state, command);
        if (request.status !== RequestStatus.OPEN) {
            return error(CoreErrors.REQUEST_NOT_OPEN, `Request ${request.id} is ${request.status}`);
        }
        return null;
    };

    // Only the player the contests point at may answer. List after requestIsOpen.
    const isWhoMustRespond = (state, command) => {
        const request = requestOf(state, command);
        if (request.whoMustRespond() !== command.playerId) {
            return error(CoreErrors.NOT_YOUR_RESPONSE, `Request ${request.id} is waiting on player ${request.whoMustRespond()}`);
        }
        return null;
    };

    const requestIsContestable = (state, command) => {
        const request = requestOf(state, command);
        if (!request.contestable) {
            return error(CoreErrors.NOT_CONTESTABLE, `Request ${request.id} can't be contested`);
        }
        return null;
    };

    return { requestExists, requestIsOpen, isWhoMustRespond, requestIsContestable };
};

export { requestGuards };
