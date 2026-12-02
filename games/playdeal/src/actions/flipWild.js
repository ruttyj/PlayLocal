import { Command } from '../protocol/commands.js';
import { Errors } from '../protocol/errors.js';
import { Event } from '../protocol/events.js';
import { turnPhases } from '../rules/phases.js';
import { isPlaying, isTurnOwner, cardHasTag } from '../rules/guards.js';
import { error } from '@play/core';
import {
    collectionOfCard,
    collectionZoneId,
    isSuperWild,
    cardIsInOwnCollection,
} from '../rules/collections.js';

// --- Guards -----------------------------------------------------------

const cardIsInHandOrOwnCollection = (state, command) => {
    const isInHand = state.zones.whereIs(command.cardId) === `hand:${command.playerId}`;
    const isInOwnCollection = cardIsInOwnCollection(state, command) === null;

    if (!isInHand && !isInOwnCollection) {
        return error(Errors.CARD_NOT_THERE, `Card ${command.cardId} is not in your hand or collections`);
    }
    return null;
};

// The super wild stays ambiguous and takes on the set of whatever collection it sits in, so
// there is nothing to flip.
const isNotSuperWild = (state, command) => {
    if (isSuperWild(state.cards.get(command.cardId))) {
        return error(Errors.CARD_CANT_DO_THAT, 'The super wild has no set of its own to flip');
    }
    return null;
};

// A collection's set comes from its cards, so flipping a wild that shares a collection would
// leave cards of two sets together. Alone, the wild takes the collection with it.
const isAloneIfInCollection = (state, command) => {
    const collectionId = collectionOfCard(state, command.cardId);
    if (collectionId === null) {
        return null;
    }

    if (state.zones.count(collectionZoneId(collectionId)) > 1) {
        return error(Errors.CARD_CANT_DO_THAT, `Card ${command.cardId} shares its collection, so it can't flip`);
    }
    return null;
};

// --- Flipping ---------------------------------------------------------

// The set after the card's current one in its definition, wrapping round to the first.
const nextSet = (card) => {
    const sets = card.sets();
    const currentIndex = sets.indexOf(card.activeSet);
    return sets[(currentIndex + 1) % sets.length];
};

// command: { type: 'flipWild', playerId, cardId }
// Switches a wild property card to its next set, in the player's hand or alone in one of their
// collections. Free: it doesn't use an action. No win check: a flipped card in a collection is
// alone there, and every set needs at least two cards, so a flip can't complete one.
export default {
    type: Command.FLIP_WILD,

    guards: [
        isPlaying,
        isTurnOwner,
        turnPhases.guard,
        cardIsInHandOrOwnCollection,
        cardHasTag('wildProperty'),
        isNotSuperWild,
        isAloneIfInCollection,
    ],

    apply(state, command, events) {
        const card = state.cards.get(command.cardId);
        card.activeSet = nextSet(card);
        // zoneId lets redaction drop the event for players who can't see a hand being flipped in.
        events.emit(Event.WILD_FLIPPED, {
            cardId: card.id,
            activeSet: card.activeSet,
            zoneId: state.zones.whereIs(card.id),
        });
    },
};
