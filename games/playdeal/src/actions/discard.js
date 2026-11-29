import { Command } from '../protocol/commands.js';
import { Errors } from '../protocol/errors.js';
import { error } from '@play/core';
import { turnPhases, cardsOverHandLimit } from '../rules/phases.js';
import {
    isPlaying,
    isTurnOwner,
    hasCardIdList,
    cardsAreIn,
} from '../rules/guards.js';

// A player only discards down to the hand limit, never below it. Discarding fewer is fine:
// the phase stays discard until the hand is small enough.
const discardsNoMoreThanNeeded = (state, command) => {
    const overLimit = cardsOverHandLimit(state, command.playerId);
    if (command.cardIds.length > overLimit) {
        return error(Errors.BAD_COMMAND, `Only ${overLimit} card(s) need discarding`);
    }
    return null;
};

// command: { type: 'discard', playerId, cardIds }
// Moves cards from the player's hand to the discard pile at the end of their turn. Once the
// hand is within the limit the phase reaches done and dispatch starts the next turn.
export default {
    type: Command.DISCARD,

    guards: [
        isPlaying,
        isTurnOwner,
        turnPhases.guard,
        hasCardIdList,
        cardsAreIn('hand'),
        discardsNoMoreThanNeeded,
    ],

    apply(state, command, events) {
        for (const cardId of command.cardIds) {
            state.zones.move(cardId, 'discard', events);
        }
    },
};
