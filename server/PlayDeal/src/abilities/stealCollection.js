const { RequestKind } = require('../state/Request');
const { openRequest } = require('../rules/requests');
const { giveCollectionTo, checkForWin } = require('../rules/collections');
const { targetsFitAbility } = require('./targets');
const { targetCollectionIsCompleteSet } = require('./takingGuards');

// Deal Breaker (DEAL_BREAKER): asks the target for one of their complete sets, with its houses
// and hotels. Contestable with "No".
// Extra command fields: targetPlayerId, targetCollectionId (the complete set to steal).

// When the target gives in, the whole set becomes a new collection of the author's at once.
// It doesn't go through the pending zone: placing it card by card would break the set on the
// way and send its buildings to the bank. The stolen set can win the game.
const takeCollection = (state, request, events) => {
    giveCollectionTo(state, request.payload.targetCollectionId, request.authorId, events);
    checkForWin(state, request.authorId, events);
};

module.exports = {
    name: 'stealCollection',

    guards: [
        targetsFitAbility,
        targetCollectionIsCompleteSet,
    ],

    apply(state, command, card, events) {
        openRequest(state, {
            kind: RequestKind.STEAL_COLLECTION,
            authorId: command.playerId,
            targetId: command.targetPlayerId,
            sourceCardId: card.id,
            payload: { targetCollectionId: command.targetCollectionId },
            contestable: card.hasTag('contestable'),
        }, events);
    },

    agreedEffects: {
        [RequestKind.STEAL_COLLECTION]: takeCollection,
    },
};
