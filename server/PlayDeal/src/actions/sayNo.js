const { Command } = require('../protocol/commands');
const { isPlaying, cardIsIn, cardHasTag } = require('../rules/guards');
const {
    requestExists,
    requestIsOpen,
    isWhoMustRespond,
    requestIsContestable,
    emitRequestChanged,
} = require('../rules/requests');

// command: { type: 'sayNo', playerId, requestId, cardId }
// Plays a "No" card from the hand against a request, passing the answer to the other side
// (D2). Either side of the request may say "No" when it is their turn to answer. Free: it
// never uses an action, even for the author whose turn it is.
module.exports = {
    type: Command.SAY_NO,

    guards: [
        isPlaying,
        requestExists,
        requestIsOpen,
        isWhoMustRespond,
        requestIsContestable,
        cardIsIn('hand'),
        cardHasTag('declineRequest'),
    ],

    apply(state, command, events) {
        const request = state.requests.get(command.requestId);
        state.zones.move(command.cardId, 'active', events);
        request.sayNo(command.playerId);
        emitRequestChanged(request, events);
    },
};
