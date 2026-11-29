import { error, CoreErrors } from '@play/core';
import { handZoneId } from './table.js';
import {
    neededNumber,
    isBuildPileNumber,
    isDiscardPileNumber,
    cardFits,
    isPlayableBy,
    isHandEmpty,
} from './rules.js';

// Guards for PlayCount's commands. Each reads the state and returns null or an error. A
// command's fields are untrusted until a guard has checked them, and guards run in order, so
// a later guard may rely on an earlier one.

const PlayCountErrors = {
    ...CoreErrors,
    HAND_NOT_EMPTY: 'HAND_NOT_EMPTY', // ending the turn without discarding while holding cards
};

const isTurnOwner = (state, command) => {
    if (state.turn.playerId !== command.playerId) {
        return error(PlayCountErrors.NOT_YOUR_TURN, 'It is not your turn');
    }
    return null;
};

// { buildPile }: one of the four build piles, 1 to 4.
const buildPileExists = (state, command) => {
    if (!isBuildPileNumber(command.buildPile)) {
        return error(PlayCountErrors.BAD_TARGET, 'Choose a build pile from 1 to 4');
    }
    return null;
};

// { discardPile }: one of the player's four discard piles, 1 to 4.
const discardPileExists = (state, command) => {
    if (!isDiscardPileNumber(command.discardPile)) {
        return error(PlayCountErrors.BAD_TARGET, 'Choose a discard pile from 1 to 4');
    }
    return null;
};

// { cardId }: a card in the player's hand, or the top card of their stock pile or of one of
// their discard piles.
const cardIsPlayable = (state, command) => {
    if (!isPlayableBy(state, command.playerId, command.cardId)) {
        return error(
            PlayCountErrors.CARD_NOT_THERE,
            `Card ${command.cardId} is not in your hand or on top of your stock or discard piles`,
        );
    }
    return null;
};

// { cardId }: a card in the player's hand.
const cardIsInHand = (state, command) => {
    if (state.zones.whereIs(command.cardId) !== handZoneId(command.playerId)) {
        return error(PlayCountErrors.CARD_NOT_THERE, `Card ${command.cardId} is not in your hand`);
    }
    return null;
};

// List after buildPileExists and cardIsPlayable, which prove the pile and the card exist.
const cardFitsBuildPile = (state, command) => {
    if (!cardFits(state, command.cardId, command.buildPile)) {
        const needed = neededNumber(state, command.buildPile);
        return error(PlayCountErrors.CARD_CANT_DO_THAT, `Build pile ${command.buildPile} needs a ${needed}`);
    }
    return null;
};

// A turn ends with a discard. Ending it without one is only for a player whose hand is empty
// because the deck ran out.
const handIsEmpty = (state, command) => {
    if (!isHandEmpty(state, command.playerId)) {
        return error(PlayCountErrors.HAND_NOT_EMPTY, 'End your turn by discarding a card from your hand');
    }
    return null;
};

export {
    PlayCountErrors,
    isTurnOwner,
    buildPileExists,
    discardPileExists,
    cardIsPlayable,
    cardIsInHand,
    cardFitsBuildPile,
    handIsEmpty,
};
