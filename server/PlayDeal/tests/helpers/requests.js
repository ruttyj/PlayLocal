const { Command } = require('../../src/protocol/commands');
const { Event } = require('../../src/protocol/events');
const { expectOk, eventsOfType } = require('./expectResult');

// Helpers for tests about requests. They read request ids from events, so tests never rely on
// ids being given out in a particular order (Z1).

// The id of the request the result opened for this target. Throws when there is none.
const requestOpenedFor = (result, targetId) => {
    for (const event of eventsOfType(result, Event.REQUEST_OPENED)) {
        if (event.targetId === targetId) {
            return event.requestId;
        }
    }
    throw new Error(`No request was opened for player ${targetId}`);
};

// Plays the first "No" in the player's hand on the request.
const sayNo = (game, playerId, requestId) => {
    const cardId = game.findCardForTests(`hand:${playerId}`, 'NOPE');
    return expectOk(game.dispatch({ type: Command.SAY_NO, playerId, requestId, cardId }));
};

// The request's status: one of RequestStatus.
const requestStatus = (game, requestId) => {
    return game.getStateForTests().requests.get(requestId).status;
};

module.exports = {
    requestOpenedFor,
    sayNo,
    requestStatus,
};
