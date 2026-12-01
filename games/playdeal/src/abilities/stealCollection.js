import { RequestKind } from '../state/Request.js';
import { openRequest } from '../rules/requests.js';
import { giveCollectionTo, checkForWin, isComplete, collectionZoneId } from '../rules/collections.js';
import { targetsFitAbility, opponentIds } from './targets.js';
import { targetCollectionIsCompleteSet } from './takingGuards.js';

// Hostile Takeover (HOSTILE_TAKEOVER): asks the target for one of their complete sets, with its houses
// and hotels. Contestable with "No".
// Extra command fields: targetPlayerId, targetCollectionId (the complete set to steal).

// When the target gives in, the whole set becomes a new collection of the author's at once.
// It doesn't go through the pending zone: placing it card by card would break the set on the
// way and send its buildings to the bank. The stolen set can win the game.
const takeCollection = (state, request, events) => {
    giveCollectionTo(state, request.payload.targetCollectionId, request.authorId, events);
    checkForWin(state, request.authorId, events);
};

export default {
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

    // Each opponent's complete set, tapped as a whole.
    moveOptions(state, playerId) {
        const options = [];
        for (const opponentId of opponentIds(state, playerId)) {
            for (const collectionId of state.collections.idsOf(opponentId)) {
                if (isComplete(state, collectionId)) {
                    options.push({
                        fields: { targetPlayerId: opponentId, targetCollectionId: collectionId },
                        targets: [{ playerId: opponentId, zoneId: collectionZoneId(collectionId) }],
                    });
                }
            }
        }
        return options;
    },
};
