import { Command } from '../protocol/commands.js';
import { turnPhases } from '../rules/phases.js';
import {
    isPlaying,
    isTurnOwner,
    hasActionsLeft,
    cardIsIn,
    cardHasTag,
} from '../rules/guards.js';
import {
    putInCollection,
    checkForWin,
    targetCollectionIsYours,
    cardFitsTarget,
} from '../rules/collections.js';
import { useAction } from '../rules/turns.js';

// command: { type: 'playProperty', playerId, cardId, collectionId? }
// Puts a property card from the player's hand into one of their collections, or into a new
// collection when collectionId is left out. Uses an action, and can win the game.
export default {
    type: Command.PLAY_PROPERTY,

    guards: [
        isPlaying,
        isTurnOwner,
        turnPhases.guard,
        hasActionsLeft,
        cardIsIn('hand'),
        cardHasTag('property'),
        targetCollectionIsYours,
        cardFitsTarget,
    ],

    apply(state, command, events) {
        putInCollection(state, command.cardId, command.playerId, command.collectionId, events);
        useAction(state, events);
        checkForWin(state, command.playerId, events);
    },
};
