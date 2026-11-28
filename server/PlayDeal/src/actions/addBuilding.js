const { Command } = require('../protocol/commands');
const { Errors } = require('../protocol/errors');
const { error } = require('../rules/result');
const { Phase } = require('../rules/phases');
const {
    isPlaying,
    isTurnOwner,
    isPhase,
    hasActionsLeft,
    cardIsIn,
} = require('../rules/guards');
const { useAction } = require('../rules/turns');
const {
    collectionZoneId,
    isBuilding,
    namedCollectionIsYours,
    whyBuildingDoesntFit,
} = require('../rules/collections');

// --- Guards -----------------------------------------------------------

const cardIsBuilding = (state, command) => {
    if (!isBuilding(state.cards.get(command.cardId))) {
        return error(Errors.CARD_CANT_DO_THAT, `Card ${command.cardId} is not a house or hotel`);
    }
    return null;
};

// The building's definition says what the set needs (rules/collections.js, "Buildings").
// List after namedCollectionIsYours.
const buildingFitsCollection = (state, command) => {
    const card = state.cards.get(command.cardId);
    const problem = whyBuildingDoesntFit(state, card, command.collectionId);
    if (problem !== null) {
        return error(Errors.CARD_DOESNT_FIT, problem);
    }
    return null;
};

// --- Action -----------------------------------------------------------

// command: { type: 'addBuilding', playerId, cardId, collectionId }
// Puts a house or hotel from the hand on one of the player's complete sets (C2). Uses an
// action. A house needs a complete set that isn't transport or a utility and has no house yet;
// a hotel needs a house there and no hotel. Each building raises the set's rent.
module.exports = {
    type: Command.ADD_BUILDING,

    guards: [
        isPlaying,
        isTurnOwner,
        isPhase(Phase.ACTION),
        hasActionsLeft,
        cardIsIn('hand'),
        cardIsBuilding,
        namedCollectionIsYours,
        buildingFitsCollection,
    ],

    apply(state, command, events) {
        state.zones.move(command.cardId, collectionZoneId(command.collectionId), events);
        useAction(state, events);
    },
};
