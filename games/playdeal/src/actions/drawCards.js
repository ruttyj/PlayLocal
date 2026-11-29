import { Command } from '../protocol/commands.js';
import { turnPhases } from '../rules/phases.js';
import { isPlaying, isTurnOwner } from '../rules/guards.js';
import { drawFromDeck, turnDrawCount } from '../rules/turns.js';

// command: { type: 'drawCards', playerId }
// The draw that opens a turn: 2 cards, or 5 when the player's hand is empty (settings).
// Drawing doesn't use an action.
export default {
    type: Command.DRAW_CARDS,

    guards: [
        isPlaying,
        isTurnOwner,
        turnPhases.guard,
    ],

    apply(state, command, events) {
        const count = turnDrawCount(state, command.playerId);
        drawFromDeck(state, command.playerId, count, events);
        state.turn.hasDrawn = true;
    },
};
