import { getSetSize, PROPERTY_SETS } from '../cards/propertySets.js';
import { Errors } from '../protocol/errors.js';
import { RequestKind } from '../state/Request.js';
import { error } from '@play/core';
import { openRequest } from '../rules/requests.js';
import {
    collectionZoneId,
    collectionSet,
    buildingIdsIn,
    propertyCount,
    namedCollectionIsYours,
} from '../rules/collections.js';
import { targetsFitAbility, pickTargets, aimOptions } from './targets.js';

// Rent cards: each target owes the rent of one of the author's collections.
// Extra command fields: collectionId (the collection rent is charged for), targetPlayerId when
// the card targets one player, and augmentCardIds for Rent Hike cards played with it.

// --- Working out the rent ---------------------------------------------

// What the houses and hotels on the collection add to its rent.
const buildingRent = (state, collectionId) => {
    let total = 0;
    for (const cardId of buildingIdsIn(state, collectionId)) {
        total += state.cards.get(cardId).definition.building.rentIncrease;
    }
    return total;
};

// The set's rent for the collection's property count, plus its buildings. A collection that
// started from super wilds can hold more cards than its set's size; it is charged as a full set.
const collectionRent = (state, collectionId) => {
    const set = collectionSet(state, collectionId);
    const countedCards = Math.min(propertyCount(state, collectionId), getSetSize(set));
    return PROPERTY_SETS[set].rent[countedCards] + buildingRent(state, collectionId);
};

// Each Rent Hike multiplies the rent again, so two of them make it four times as much.
const rentMultiplier = (state, augmentCardIds) => {
    let multiplier = 1;
    for (const cardId of augmentCardIds || []) {
        multiplier *= state.cards.get(cardId).definition.rentAugment.multiply;
    }
    return multiplier;
};

// --- Guards -----------------------------------------------------------

// A rent card names the sets it charges for. A collection of super wilds alone belongs to no
// set yet, so no rent card covers it.
const rentCardCoversCollection = (state, command) => {
    const rentSets = state.cards.get(command.cardId).definition.ability.sets;
    const set = collectionSet(state, command.collectionId);
    if (!rentSets.includes(set)) {
        return error(Errors.CARD_DOESNT_FIT, `Card ${command.cardId} doesn't charge rent for a ${set} collection`);
    }
    return null;
};

export default {
    name: 'chargeRent',

    // Rent Hike cards may be played with a rent card (C2), through augmentCardIds.
    augmentTag: 'rentAugment',

    guards: [
        namedCollectionIsYours,
        rentCardCoversCollection,
        targetsFitAbility,
    ],

    apply(state, command, card, events) {
        const target = card.definition.ability.target;
        const amount = collectionRent(state, command.collectionId)
            * rentMultiplier(state, command.augmentCardIds);

        for (const targetId of pickTargets(state, command, target)) {
            openRequest(state, {
                kind: RequestKind.PAY_VALUE,
                authorId: command.playerId,
                targetId,
                sourceCardId: card.id,
                payload: { amount, collectionId: command.collectionId },
                contestable: card.hasTag('contestable'),
            }, events);
        }
    },

    // Each of the player's collections the card charges for (tapped first), and for a card
    // aimed at one player, each opponent (tapped next). Rent Hikes are offered as a pick by
    // legalMoves, through augmentTag.
    moveOptions(state, playerId, card) {
        const { sets, target } = card.definition.ability;
        const options = [];
        for (const collectionId of state.collections.idsOf(playerId)) {
            if (!sets.includes(collectionSet(state, collectionId))) {
                continue;
            }

            const collectionSpot = { zoneId: collectionZoneId(collectionId) };
            for (const aim of aimOptions(state, playerId, target)) {
                // Rent is played on the collection, so a card aimed at everyone needs no
                // centre area as well.
                const aimTargets = aim.targets.filter(spot => spot.area !== 'play');
                options.push({
                    fields: { collectionId, ...aim.fields },
                    targets: [collectionSpot, ...aimTargets],
                });
            }
        }
        return options;
    },

    collectionRent,
};
