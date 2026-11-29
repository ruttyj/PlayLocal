import { Command } from '../protocol/commands.js';
import { Errors } from '../protocol/errors.js';
import { turnPhases } from '../rules/phases.js';
import { isPlaying, isTurnOwner, cardHasTag } from '../rules/guards.js';
import { error } from '@play/core';
import {
    collectionOfCard,
    putInCollection,
    checkForWin,
    targetCollectionIsYours,
    cardFitsTarget,
    cardIsInOwnCollection,
} from '../rules/collections.js';

// Moving a card onto the collection it's already in would do nothing but put it on top.
const isNotSameCollection = (state, command) => {
    if (collectionOfCard(state, command.cardId) === command.collectionId) {
        return error(Errors.BAD_TARGET, `Card ${command.cardId} is already in collection ${command.collectionId}`);
    }
    return null;
};

// command: { type: 'moveProperty', playerId, cardId, collectionId? }
// Moves a property card from one of the player's collections to another of theirs, or to a new
// collection when collectionId is left out. Free: it doesn't use an action. Can win the game
// (rearranging can complete a set). Moving a card out of a complete set breaks it, and its
// houses and hotels go to the bank; a collection left empty is removed. Houses and hotels
// themselves can't be moved.
export default {
    type: Command.MOVE_PROPERTY,

    guards: [
        isPlaying,
        isTurnOwner,
        turnPhases.guard,
        cardIsInOwnCollection,
        cardHasTag('property'),
        targetCollectionIsYours,
        isNotSameCollection,
        cardFitsTarget,
    ],

    apply(state, command, events) {
        putInCollection(state, command.cardId, command.playerId, command.collectionId, events);
        checkForWin(state, command.playerId, events);
    },
};
