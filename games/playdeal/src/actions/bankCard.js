import { Command } from '../protocol/commands.js';
import { turnPhases } from '../rules/phases.js';
import {
    isPlaying,
    isTurnOwner,
    hasActionsLeft,
    cardIsIn,
    cardHasTag,
} from '../rules/guards.js';
import { useAction } from '../rules/turns.js';

// command: { type: 'bankCard', playerId, cardId }
// Puts a cash or action card from the player's hand into their bank. Uses an action.
export default {
    type: Command.BANK_CARD,

    guards: [
        isPlaying,
        isTurnOwner,
        turnPhases.guard,
        hasActionsLeft,
        cardIsIn('hand'),
        cardHasTag('bankable'),
    ],

    apply(state, command, events) {
        state.zones.move(command.cardId, `bank:${command.playerId}`, events);
        useAction(state, events);
    },
};
