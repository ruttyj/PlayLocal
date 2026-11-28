const { RequestKind } = require('../state/Request');
const { openRequest, moveToPending } = require('../rules/requests');
const { collectionOfCard, tidyCollection } = require('../rules/collections');
const { targetsFitAbility } = require('./targets');
const { targetCardCanBeTaken } = require('./takingGuards');

// Steal Property (STEAL_PROPERTY): asks the target for one property card that isn't part of a
// complete set. Contestable with "No".
// Extra command fields: targetPlayerId, targetCardId (the card to steal).

// When the target gives in, the card waits in the request's pending zone and the author places
// it with placeProperty, as with paid property (D3). Nothing can move the card while the
// request is open: the author's turn is in the responses phase and the target can only answer.
const takeCard = (state, request, events) => {
    const cardId = request.payload.targetCardId;
    const fromCollectionId = collectionOfCard(state, cardId);

    moveToPending(state, request.id, cardId, events);
    tidyCollection(state, fromCollectionId, events);
};

module.exports = {
    name: 'stealProperty',

    guards: [
        targetsFitAbility,
        targetCardCanBeTaken,
    ],

    apply(state, command, card, events) {
        openRequest(state, {
            kind: RequestKind.STEAL_PROPERTY,
            authorId: command.playerId,
            targetId: command.targetPlayerId,
            sourceCardId: card.id,
            payload: { targetCardId: command.targetCardId },
            contestable: card.hasTag('contestable'),
        }, events);
    },

    agreedEffects: {
        [RequestKind.STEAL_PROPERTY]: takeCard,
    },
};
