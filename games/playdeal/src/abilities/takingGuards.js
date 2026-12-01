import { Errors } from '../protocol/errors.js';
import { error } from '@play/core';
import { collectionOfCard, collectionZoneId, isComplete } from '../rules/collections.js';

// Guards for the abilities that take property from another player: stealProperty,
// swapProperty and stealCollection. Each reads command.targetPlayerId, so list them after
// targetsFitAbility, which checks that player exists and isn't the sender.
//
// Standard rules: a single card can't be stolen or swapped out of a complete set, and only a
// complete set can be stolen whole.

// Why the card can't change hands on its own, or null when it can: it must be a property card
// in one of ownerId's collections, and not part of a complete set.
const whyCardCantBeTaken = (state, cardId, ownerId) => {
    const collectionId = collectionOfCard(state, cardId);
    const isOwnersCollection = collectionId !== null
        && state.collections.ownerOf(collectionId) === ownerId;
    if (!isOwnersCollection) {
        return error(Errors.BAD_TARGET, `Card ${cardId} is not in one of player ${ownerId}'s collections`);
    }

    if (!state.cards.get(cardId).hasTag('property')) {
        return error(Errors.BAD_TARGET, `Card ${cardId} is not a property card`);
    }
    if (isComplete(state, collectionId)) {
        return error(Errors.BAD_TARGET, `Card ${cardId} is part of a complete set`);
    }
    return null;
};

// { targetCardId }: the target player's property card to take.
const targetCardCanBeTaken = (state, command) => {
    return whyCardCantBeTaken(state, command.targetCardId, command.targetPlayerId);
};

// { offeredCardId }: the sender's own property card to give in exchange.
const offeredCardCanBeGiven = (state, command) => {
    return whyCardCantBeTaken(state, command.offeredCardId, command.playerId);
};

// { targetCollectionId }: one of the target player's collections, and a complete set.
const targetCollectionIsCompleteSet = (state, command) => {
    const collectionId = command.targetCollectionId;
    if (state.collections.ownerOf(collectionId) !== command.targetPlayerId) {
        return error(Errors.BAD_TARGET, `Collection ${collectionId} is not one of player ${command.targetPlayerId}'s`);
    }
    if (!isComplete(state, collectionId)) {
        return error(Errors.BAD_TARGET, `Collection ${collectionId} is not a complete set`);
    }
    return null;
};

// --- Legal moves ------------------------------------------------------

// The cards that could change hands from ownerId's table, each as the spot a client taps:
// [{ playerId, zoneId, cardId }], collection by collection.
const takeableCardSpots = (state, ownerId) => {
    const spots = [];
    for (const collectionId of state.collections.idsOf(ownerId)) {
        const zoneId = collectionZoneId(collectionId);
        for (const cardId of state.zones.cardsIn(zoneId)) {
            if (whyCardCantBeTaken(state, cardId, ownerId) === null) {
                spots.push({ playerId: ownerId, zoneId, cardId });
            }
        }
    }
    return spots;
};

export {
    takeableCardSpots,
    targetCardCanBeTaken,
    offeredCardCanBeGiven,
    targetCollectionIsCompleteSet,
};
