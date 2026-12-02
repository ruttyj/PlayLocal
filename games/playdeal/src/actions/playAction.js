import { Command } from '../protocol/commands.js';
import { Errors } from '../protocol/errors.js';
import { error, runGuards } from '@play/core';
import { turnPhases } from '../rules/phases.js';
import {
    isPlaying,
    isTurnOwner,
    cardIsIn,
} from '../rules/guards.js';
import { useAction } from '../rules/turns.js';
import { abilityFor } from '../abilities/index.js';

// --- Helpers ----------------------------------------------------------

// augmentCardIds is optional; a missing list means no augments.
const augmentCardIdsOf = (command) => {
    return command.augmentCardIds || [];
};

const abilityOfPlayedCard = (state, command) => {
    return abilityFor(state.cards.get(command.cardId));
};

// --- Guards -----------------------------------------------------------

const cardHasAbility = (state, command) => {
    if (!abilityOfPlayedCard(state, command)) {
        return error(Errors.CARD_CANT_DO_THAT, `Card ${command.cardId} can't be played as an action`);
    }
    return null;
};

// { augmentCardIds? }: other cards played together with this one, like Rent Hike with a
// rent card. Duplicates, or the played card itself, would be counted twice.
const hasAugmentList = (state, command) => {
    const augmentCardIds = command.augmentCardIds;
    if (augmentCardIds === undefined || augmentCardIds === null) {
        return null;
    }

    if (!Array.isArray(augmentCardIds)) {
        return error(Errors.BAD_COMMAND, 'augmentCardIds must be a list of card ids');
    }
    const hasDuplicates = new Set(augmentCardIds).size !== augmentCardIds.length;
    if (hasDuplicates || augmentCardIds.includes(command.cardId)) {
        return error(Errors.BAD_COMMAND, 'augmentCardIds lists a card more than once');
    }
    return null;
};

const augmentsAreInHand = (state, command) => {
    const handZoneId = `hand:${command.playerId}`;
    for (const cardId of augmentCardIdsOf(command)) {
        if (state.zones.whereIs(cardId) !== handZoneId) {
            return error(Errors.CARD_NOT_THERE, `Card ${cardId} is not in your hand`);
        }
    }
    return null;
};

// The ability says which cards may augment it (augmentTag); most take none.
const augmentsFitAbility = (state, command) => {
    const augmentCardIds = augmentCardIdsOf(command);
    if (augmentCardIds.length === 0) {
        return null;
    }

    const augmentTag = abilityOfPlayedCard(state, command).augmentTag;
    if (!augmentTag) {
        return error(Errors.BAD_COMMAND, `Card ${command.cardId} can't be played with other cards`);
    }
    for (const cardId of augmentCardIds) {
        if (!state.cards.get(cardId).hasTag(augmentTag)) {
            return error(Errors.CARD_CANT_DO_THAT, `Card ${cardId} can't be played with card ${command.cardId}`);
        }
    }
    return null;
};

// Each augment uses an action of its own (C2), so Rent Hike with a rent card needs two.
const hasActionsForEveryCard = (state, command) => {
    const actionsNeeded = 1 + augmentCardIdsOf(command).length;
    const actionsLeft = state.settings.actionsPerTurn - state.turn.actionsUsed;
    if (actionsNeeded > actionsLeft) {
        return error(Errors.NO_ACTIONS_LEFT, `Needs ${actionsNeeded} action(s), ${actionsLeft} left`);
    }
    return null;
};

const abilityGuards = (state, command) => {
    return runGuards(abilityOfPlayedCard(state, command).guards, state, command);
};

// --- Action -----------------------------------------------------------

// The active pile holds only the latest play, so the play before this one goes to the discard
// pile first (its requests are settled: a turn can't play an action while one waits).
const clearActivePile = (state, events) => {
    for (const cardId of state.zones.cardsIn('active')) {
        state.zones.move(cardId, 'discard', events);
    }
};

// command: { type: 'playAction', playerId, cardId, augmentCardIds?, ...the ability's fields }
// Plays an action card from the hand for its ability (C2). The previous play leaves the active
// pile for the discard pile, then the card and any augments go to the active pile and each uses
// an action; then the ability does its effect, which may open requests (the turn then waits in
// the responses phase).
export default {
    type: Command.PLAY_ACTION,

    guards: [
        isPlaying,
        isTurnOwner,
        turnPhases.guard,
        cardIsIn('hand'),
        cardHasAbility,
        hasAugmentList,
        augmentsAreInHand,
        augmentsFitAbility,
        hasActionsForEveryCard,
        abilityGuards,
    ],

    apply(state, command, events) {
        const card = state.cards.get(command.cardId);
        const playedCardIds = [card.id, ...augmentCardIdsOf(command)];
        clearActivePile(state, events);
        for (const cardId of playedCardIds) {
            state.zones.move(cardId, 'active', events);
            useAction(state, events);
        }

        abilityFor(card).apply(state, command, card, events);
    },
};
