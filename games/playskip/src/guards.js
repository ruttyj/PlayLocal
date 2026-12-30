import { error, CoreErrors } from '@play/core';
import { handZoneId } from './table.js';
import { choicesOf, specialLabel } from './specialCards.js';
import {
    neededNumber,
    isBuildPileNumber,
    isDiscardPileNumber,
    cardFits,
    isPlayableBy,
    isHandEmpty,
} from './rules.js';
import { lastPlay, playersToAnswer } from './undo.js';

// Guards for PlaySkip's commands. Each reads the state and returns null or an error. A
// command's fields are untrusted until a guard has checked them, and guards run in order, so
// a later guard may rely on an earlier one.

const PlaySkipErrors = {
    ...CoreErrors,
    HAND_NOT_EMPTY: 'HAND_NOT_EMPTY', // ending the turn without discarding while holding cards
    NOTHING_TO_UNDO: 'NOTHING_TO_UNDO', // the player on turn has no play to take back
    UNDO_ALREADY_ASKED: 'UNDO_ALREADY_ASKED', // the others are still answering the last request
};

const isTurnOwner = (state, command) => {
    if (state.turn.playerId !== command.playerId) {
        return error(PlaySkipErrors.NOT_YOUR_TURN, 'It is not your turn');
    }
    return null;
};

// { buildPile }: one of the four build piles, 1 to 4.
const buildPileExists = (state, command) => {
    if (!isBuildPileNumber(command.buildPile)) {
        return error(PlaySkipErrors.BAD_TARGET, 'Choose a build pile from 1 to 4');
    }
    return null;
};

// { discardPile }: one of the player's discard piles, by its number.
const discardPileExists = (state, command) => {
    if (!isDiscardPileNumber(state, command.discardPile)) {
        return error(PlaySkipErrors.BAD_TARGET, `Choose a discard pile from 1 to ${state.settings.discardPiles}`);
    }
    return null;
};

// { cardId }: a card in the player's hand, or the top card of their stock pile or of one of
// their discard piles.
const cardIsPlayable = (state, command) => {
    if (!isPlayableBy(state, command.playerId, command.cardId)) {
        return error(
            PlaySkipErrors.CARD_NOT_THERE,
            `Card ${command.cardId} is not in your hand or on top of your stock or discard piles`,
        );
    }
    return null;
};

// { cardId }: a card in the player's hand.
const cardIsInHand = (state, command) => {
    if (state.zones.whereIs(command.cardId) !== handZoneId(command.playerId)) {
        return error(PlaySkipErrors.CARD_NOT_THERE, `Card ${command.cardId} is not in your hand`);
    }
    return null;
};

// List after buildPileExists and cardIsPlayable, which prove the pile and the card exist.
const cardFitsBuildPile = (state, command) => {
    const { cardId, buildPile } = command;
    if (cardFits(state, cardId, buildPile)) {
        return null;
    }

    const card = state.cards.get(cardId);
    if (card.hasTag('action')) {
        return error(PlaySkipErrors.CARD_CANT_DO_THAT, 'Play action cards on the Action pile');
    }
    if (card.hasTag('special')) {
        return error(PlaySkipErrors.CARD_CANT_DO_THAT, `Build pile ${buildPile} is empty, so ${specialLabel(card.definition)} can't go on it`);
    }
    return error(PlaySkipErrors.CARD_CANT_DO_THAT, `Build pile ${buildPile} needs a ${neededNumber(state, buildPile)}`);
};

// { operation }: one of the ways the card can be played, for a card that has a choice (±, ×÷). List
// after cardIsPlayable, which proves the card exists.
const choiceIsMade = (state, command) => {
    const { definition } = state.cards.get(command.cardId);
    const choices = choicesOf(definition);
    if (choices !== null && !choices.includes(command.operation)) {
        return error(PlaySkipErrors.BAD_COMMAND, `Choose how to play the ${specialLabel(definition)}: ${choices.join(' or ')}`);
    }
    return null;
};

// A turn ends with a discard. Ending it without one is only for a player whose hand is empty
// because the deck ran out.
const handIsEmpty = (state, command) => {
    if (!isHandEmpty(state, command.playerId)) {
        return error(PlaySkipErrors.HAND_NOT_EMPTY, 'End your turn by discarding a card from your hand');
    }
    return null;
};

// --- Undo -------------------------------------------------------------

// The last play or discard that can go back is the player's own.
const hasPlayToUndo = (state, command) => {
    if (lastPlay(state)?.playerId !== command.playerId) {
        if (state.turn.playerId !== command.playerId) {
            return error(PlaySkipErrors.NOT_YOUR_TURN, 'It is too late to take your card back');
        }
        return error(PlaySkipErrors.NOTHING_TO_UNDO, 'There is no play you can take back');
    }
    if (state.turn.undoRequest !== null) {
        return error(PlaySkipErrors.UNDO_ALREADY_ASKED, 'You have already asked to take that card back');
    }
    return null;
};

// { approve }: true or false and nothing else, so that a client sending the text "false" doesn't
// count as a yes.
const isYesOrNo = (state, command) => {
    if (typeof command.approve !== 'boolean') {
        return error(PlaySkipErrors.BAD_COMMAND, 'approve must be true or false');
    }
    return null;
};

// { cardId }: the card the open request is about. An answer names it because it can arrive late,
// when the player has played on and is already asking about another play.
const isUndoOpen = (state, command) => {
    const isOpen = state.turn.undoRequest !== null && lastPlay(state).cardId === command.cardId;
    if (!isOpen) {
        return error(PlaySkipErrors.REQUEST_NOT_OPEN, 'Nobody is asking to take that card back any more');
    }
    return null;
};

const isStillToAnswer = (state, command) => {
    if (!playersToAnswer(state).includes(command.playerId)) {
        return error(PlaySkipErrors.NOT_YOUR_RESPONSE, 'You have no answer to give about that card');
    }
    return null;
};

export {
    PlaySkipErrors,
    isTurnOwner,
    buildPileExists,
    discardPileExists,
    cardIsPlayable,
    cardIsInHand,
    cardFitsBuildPile,
    choiceIsMade,
    handIsEmpty,
    hasPlayToUndo,
    isYesOrNo,
    isUndoOpen,
    isStillToAnswer,
};
