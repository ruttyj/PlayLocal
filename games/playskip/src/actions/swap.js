import { error } from '@play/core';
import { dealOne, fillHand, shuffleIntoDeck } from '../deck.js';
import { cardIsPlayable, isTurnOwner, PlaySkipErrors } from '../guards.js';
import { isHandEmpty, swapChoices } from '../rules.js';
import { handZoneId, stockZoneId } from '../table.js';
import { phases } from '../turns.js';
import { dropUndoRequest, forgetPlays } from '../undo.js';

const isSwap = (state, { cardId }) => {
    if (state.cards.get(cardId).key !== 'SWAP') {
        return error(PlaySkipErrors.CARD_CANT_DO_THAT, 'Choose a Swap card');
    }
    return null;
};

// Commit the card before choosing replacements. A reconnect during the choice resumes
// the same Swap, and playing the last stock card still wins immediately.
const playSwapAction = {
    type: 'playSwap',
    guards: [isTurnOwner, phases.guard, cardIsPlayable, isSwap],
    apply(state, { playerId, cardId }, events) {
        dropUndoRequest(state, events);
        forgetPlays(state);
        state.zones.move(cardId, 'action', events);
        state.turn.madeProgress = true;

        if (state.zones.count(stockZoneId(playerId)) === 0) {
            state.winnerId = playerId;
            return;
        }
        if (isHandEmpty(state, playerId)) {
            fillHand(state, playerId, events);
            return;
        }
        if (state.zones.count('deck') > 0) {
            state.turn.swapCardId = cardId;
        }
    },
};

const validSwapSelection = (state, { playerId, swapCardId, cardIds }) => {
    if (swapCardId !== state.turn.swapCardId) {
        return error(PlaySkipErrors.REQUEST_NOT_OPEN, 'That Swap is no longer open');
    }

    const { options, max } = swapChoices(state, playerId);
    if (!Array.isArray(cardIds) || cardIds.length > max || new Set(cardIds).size !== cardIds.length) {
        return error(PlaySkipErrors.BAD_COMMAND, `Choose up to ${max} different cards`);
    }
    for (const cardId of cardIds) {
        if (!options.includes(cardId)) {
            return error(PlaySkipErrors.CARD_NOT_THERE, 'Choose only cards from your hand');
        }
    }
    return null;
};

const finishSwapAction = {
    type: 'finishSwap',
    guards: [isTurnOwner, phases.guard, validSwapSelection],
    apply(state, { playerId, cardIds }, events) {
        state.turn.swapCardId = null;
        if (cardIds.length === 0) {
            return;
        }

        // Drawing first keeps the exchanged cards out of this draw, even for a full-hand swap.
        const hand = handZoneId(playerId);
        for (let drawn = 0; drawn < cardIds.length; drawn += 1) {
            dealOne(state, hand, events);
        }
        shuffleIntoDeck(state, cardIds, events);
    },
};

export { playSwapAction, finishSwapAction };
