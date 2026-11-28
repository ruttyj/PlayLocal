const { RequestKind } = require('../state/Request');
const { openRequest, moveToPending } = require('../rules/requests');
const { collectionOfCard, tidyCollection, putInCollection } = require('../rules/collections');
const { targetsFitAbility } = require('./targets');
const { targetCardCanBeTaken, offeredCardCanBeGiven } = require('./takingGuards');

// Swap Property (SWAP_PROPERTY): offers one of the author's property cards for one of the
// target's. Neither card may be part of a complete set. Contestable with "No".
// Extra command fields: targetPlayerId, targetCardId (the card to take), offeredCardId (the
// author's card to give in exchange).

// When the target gives in, the target's card waits in the request's pending zone for the
// author to place with placeProperty (D3). The offered card goes straight into a new
// collection of the target's: it isn't their turn, so they rearrange it on their own turn.
// A single card can't complete a set, so neither side can win from the swap itself.
const swapCards = (state, request, events) => {
    const { targetCardId, offeredCardId } = request.payload;
    const targetsCollectionId = collectionOfCard(state, targetCardId);

    moveToPending(state, request.id, targetCardId, events);
    tidyCollection(state, targetsCollectionId, events);
    putInCollection(state, offeredCardId, request.targetId, null, events);
};

module.exports = {
    name: 'swapProperty',

    guards: [
        targetsFitAbility,
        targetCardCanBeTaken,
        offeredCardCanBeGiven,
    ],

    apply(state, command, card, events) {
        openRequest(state, {
            kind: RequestKind.SWAP_PROPERTY,
            authorId: command.playerId,
            targetId: command.targetPlayerId,
            sourceCardId: card.id,
            payload: {
                targetCardId: command.targetCardId,
                offeredCardId: command.offeredCardId,
            },
            contestable: card.hasTag('contestable'),
        }, events);
    },

    agreedEffects: {
        [RequestKind.SWAP_PROPERTY]: swapCards,
    },
};
