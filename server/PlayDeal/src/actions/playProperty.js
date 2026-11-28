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
const {
    putInCollection,
    checkForWin,
    targetCollectionIsYours,
    cardFitsTarget,
} = require('../rules/collections');
const { useAction } = require('../rules/turns');

// command: { type: 'playProperty', playerId, cardId, collectionId? }
// Puts a property card from the player's hand into one of their collections, or into a new
// collection when collectionId is left out. Uses an action, and can win the game.
module.exports = {
    type: Command.PLAY_PROPERTY,

    guards: [
        isPlaying,
        isTurnOwner,
        isPhase(Phase.ACTION),
        hasActionsLeft,
        cardIsIn('hand'),
        cardHasTag('property'),
        targetCollectionIsYours,
        cardFitsTarget,
    ],

    apply(state, command, events) {
        putInCollection(state, command.cardId, command.playerId, command.collectionId, events);
        useAction(state, events);
        checkForWin(state, command.playerId, events);
    },
};
