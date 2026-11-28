const { Command } = require('../protocol/commands');
const { Phase } = require('../rules/phases');
const { isPlaying, isTurnOwner, isPhase } = require('../rules/guards');

// command: { type: 'endTurn', playerId }
// Records that the player is finished. With too many cards in hand the phase becomes discard;
// otherwise it reaches done and dispatch starts the next player's turn straight away.
module.exports = {
    type: Command.END_TURN,

    guards: [
        isPlaying,
        isTurnOwner,
        isPhase(Phase.ACTION),
    ],

    apply(state) {
        state.turn.wantsToEnd = true;
    },
};
