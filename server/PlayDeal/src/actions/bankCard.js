const { Command } = require('../protocol/commands');
const { Phase } = require('../rules/phases');
const {
    isPlaying,
    isTurnOwner,
    isPhase,
    hasActionsLeft,
    cardIsIn,
    cardHasTag,
} = require('../rules/guards');
const { useAction } = require('../rules/turns');

// command: { type: 'bankCard', playerId, cardId }
// Puts a cash or action card from the player's hand into their bank. Uses an action.
module.exports = {
    type: Command.BANK_CARD,

    guards: [
        isPlaying,
        isTurnOwner,
        isPhase(Phase.ACTION),
        hasActionsLeft,
        cardIsIn('hand'),
        cardHasTag('bankable'),
    ],

    apply(state, command, events) {
        state.zones.move(command.cardId, `bank:${command.playerId}`, events);
        useAction(state, events);
    },
};
