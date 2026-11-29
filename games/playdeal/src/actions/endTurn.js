import { Command } from '../protocol/commands.js';
import { turnPhases } from '../rules/phases.js';
import { isPlaying, isTurnOwner } from '../rules/guards.js';

// command: { type: 'endTurn', playerId }
// Records that the player is finished. With too many cards in hand the phase becomes discard;
// otherwise it reaches done and dispatch starts the next player's turn straight away.
export default {
    type: Command.END_TURN,

    guards: [
        isPlaying,
        isTurnOwner,
        turnPhases.guard,
    ],

    apply(state) {
        state.turn.wantsToEnd = true;
    },
};
