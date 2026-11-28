const { Errors } = require('../protocol/errors');
const { Stage } = require('../protocol/stages');
const { error } = require('./result');
const { currentPhase } = require('./phases');

// Guards (B2): small named checks that each action lists in order. A guard takes
// (state, command) and returns null when the command may go ahead, or an error saying why not.
// Guards only read state, so a refused command never leaves the game half-changed.
// They run in order and stop at the first error, so a later guard can rely on an earlier one
// (cardHasTag knows the card exists because cardIsIn ran first).
// A check that only one action needs lives in that action's file instead of here.

const runGuards = (guards, state, command) => {
    for (const guard of guards) {
        const problem = guard(state, command);
        if (problem) {
            return problem;
        }
    }
    return null;
};

// --- Game stage -------------------------------------------------------

const isInLobby = (state) => {
    if (state.status.stage !== Stage.LOBBY) {
        return error(Errors.GAME_ALREADY_STARTED, 'The game has already started');
    }
    return null;
};

// Listed first by every turn action: the guards after it read state.turn, which is null
// until the game starts.
const isPlaying = (state) => {
    if (state.status.stage !== Stage.PLAYING) {
        return error(Errors.GAME_NOT_STARTED, 'The game has not started yet');
    }
    return null;
};

// --- Turn -------------------------------------------------------------

const isTurnOwner = (state, command) => {
    if (state.turn.playerId !== command.playerId) {
        return error(Errors.NOT_YOUR_TURN, 'It is not your turn');
    }
    return null;
};

const isPhase = (phase) => {
    return (state) => {
        const current = currentPhase(state);
        if (current !== phase) {
            return error(Errors.WRONG_PHASE, `Needs the ${phase} phase, the turn is in ${current}`);
        }
        return null;
    };
};

const hasActionsLeft = (state) => {
    const limit = state.settings.actionsPerTurn;
    if (state.turn.actionsUsed >= limit) {
        return error(Errors.NO_ACTIONS_LEFT, `All ${limit} actions are used`);
    }
    return null;
};

// --- Cards ------------------------------------------------------------

// For commands with one card: { cardId }. zoneKind is 'hand', 'bank'... and the zone belongs
// to the player sending the command. An unknown or malformed cardId is simply not there.
const cardIsIn = (zoneKind) => {
    return (state, command) => {
        const zoneId = `${zoneKind}:${command.playerId}`;
        if (state.zones.whereIs(command.cardId) !== zoneId) {
            return error(Errors.CARD_NOT_THERE, `Card ${command.cardId} is not in your ${zoneKind}`);
        }
        return null;
    };
};

const cardHasTag = (tag) => {
    return (state, command) => {
        if (!state.cards.get(command.cardId).hasTag(tag)) {
            return error(Errors.CARD_CANT_DO_THAT, `Card ${command.cardId} is not ${tag}`);
        }
        return null;
    };
};

// For commands with several cards: { cardIds }. Duplicates are refused because each id would
// otherwise count twice (two discards, or the same cash paid twice).
const hasCardIdList = (state, command) => {
    const cardIds = command.cardIds;
    if (!Array.isArray(cardIds) || cardIds.length === 0) {
        return error(Errors.BAD_COMMAND, 'cardIds must be a list of at least one card id');
    }

    const hasDuplicates = new Set(cardIds).size !== cardIds.length;
    if (hasDuplicates) {
        return error(Errors.BAD_COMMAND, 'cardIds lists the same card more than once');
    }
    return null;
};

// The list form of cardIsIn. List hasCardIdList before it.
const cardsAreIn = (zoneKind) => {
    return (state, command) => {
        const zoneId = `${zoneKind}:${command.playerId}`;
        for (const cardId of command.cardIds) {
            if (state.zones.whereIs(cardId) !== zoneId) {
                return error(Errors.CARD_NOT_THERE, `Card ${cardId} is not in your ${zoneKind}`);
            }
        }
        return null;
    };
};

module.exports = {
    runGuards,
    isInLobby,
    isPlaying,
    isTurnOwner,
    isPhase,
    hasActionsLeft,
    cardIsIn,
    cardHasTag,
    hasCardIdList,
    cardsAreIn,
};
