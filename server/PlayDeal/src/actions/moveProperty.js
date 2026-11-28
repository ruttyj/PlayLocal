const { Command } = require('../protocol/commands');
const { Errors } = require('../protocol/errors');
const { Phase } = require('../rules/phases');
const { isPlaying, isTurnOwner, isPhase, cardHasTag } = require('../rules/guards');
const { error } = require('../rules/result');
const {
    collectionOfCard,
    putInCollection,
    checkForWin,
    targetCollectionIsYours,
    cardFitsTarget,
    cardIsInOwnCollection,
} = require('../rules/collections');

// Moving a card onto the collection it's already in would do nothing but put it on top.
const isNotSameCollection = (state, command) => {
    if (collectionOfCard(state, command.cardId) === command.collectionId) {
        return error(Errors.BAD_TARGET, `Card ${command.cardId} is already in collection ${command.collectionId}`);
    }
    return null;
};

// command: { type: 'moveProperty', playerId, cardId, collectionId? }
// Moves a property card from one of the player's collections to another of theirs, or to a new
// collection when collectionId is left out. Free: it doesn't use an action. Can win the game
// (rearranging can complete a set). Moving a card out of a complete set breaks it, and its
// houses and hotels go to the bank; a collection left empty is removed. Houses and hotels
// themselves can't be moved.
module.exports = {
    type: Command.MOVE_PROPERTY,

    guards: [
        isPlaying,
        isTurnOwner,
        isPhase(Phase.ACTION),
        cardIsInOwnCollection,
        cardHasTag('property'),
        targetCollectionIsYours,
        isNotSameCollection,
        cardFitsTarget,
    ],

    apply(state, command, events) {
        putInCollection(state, command.cardId, command.playerId, command.collectionId, events);
        checkForWin(state, command.playerId, events);
    },
};
