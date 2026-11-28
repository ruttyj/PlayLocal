const { Command } = require('../protocol/commands');
const { Phase } = require('../rules/phases');
const { isPlaying, isTurnOwner, isPhase } = require('../rules/guards');
const { drawFromDeck, turnDrawCount } = require('../rules/turns');

// command: { type: 'drawCards', playerId }
// The draw that opens a turn: 2 cards, or 5 when the player's hand is empty (settings).
// Drawing doesn't use an action.
module.exports = {
    type: Command.DRAW_CARDS,

    guards: [
        isPlaying,
        isTurnOwner,
        isPhase(Phase.DRAW),
    ],

    apply(state, command, events) {
        const count = turnDrawCount(state, command.playerId);
        drawFromDeck(state, command.playerId, count, events);
        state.turn.hasDrawn = true;
    },
};
