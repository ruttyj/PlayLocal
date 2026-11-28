const { Command } = require('../protocol/commands');
const { Errors } = require('../protocol/errors');
const { error } = require('../rules/result');
const { Phase, cardsOverHandLimit } = require('../rules/phases');
const {
    isPlaying,
    isTurnOwner,
    isPhase,
    hasCardIdList,
    cardsAreIn,
} = require('../rules/guards');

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
module.exports = {
    type: Command.DISCARD,

    guards: [
        isPlaying,
        isTurnOwner,
        isPhase(Phase.DISCARD),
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
