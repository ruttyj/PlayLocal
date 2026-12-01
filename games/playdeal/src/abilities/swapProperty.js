import { RequestKind } from '../state/Request.js';
import { openRequest, moveToPending } from '../rules/requests.js';
import { collectionOfCard, tidyCollection, putInCollection } from '../rules/collections.js';
import { targetsFitAbility, opponentIds } from './targets.js';
import { targetCardCanBeTaken, offeredCardCanBeGiven, takeableCardSpots } from './takingGuards.js';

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

export default {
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

    // Every pairing of an opponent's card that could be taken (tapped first) with one of the
    // player's own that could be given (tapped next).
    moveOptions(state, playerId) {
        const ownSpots = takeableCardSpots(state, playerId);
        const options = [];
        for (const opponentId of opponentIds(state, playerId)) {
            for (const theirSpot of takeableCardSpots(state, opponentId)) {
                for (const ownSpot of ownSpots) {
                    options.push({
                        fields: {
                            targetPlayerId: opponentId,
                            targetCardId: theirSpot.cardId,
                            offeredCardId: ownSpot.cardId,
                        },
                        targets: [theirSpot, ownSpot],
                    });
                }
            }
        }
        return options;
    },
};
