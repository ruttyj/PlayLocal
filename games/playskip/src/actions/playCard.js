import { TOP_NUMBER, buildPileZoneId, stockZoneId } from '../table.js';
import { definitionPlayed, playResult } from '../specialCards.js';
import { buildPileValue, isHandEmpty } from '../rules.js';
import { fillHand, shuffleIntoDeck } from '../deck.js';
import { phases } from '../turns.js';
import { dropUndoRequest, forgetPlays, recordPlay } from '../undo.js';
import {
    isTurnOwner,
    buildPileExists,
    cardIsPlayable,
    cardFitsBuildPile,
    choiceIsMade,
} from '../guards.js';

// command: { type: 'playCard', playerId, cardId, buildPile, operation }
// Plays a card from the hand, or the top of the stock pile or of a discard pile, onto a build
// pile. Emptying the stock pile wins at once. A build pile that reaches 12, or that a special card
// takes back to 0, is shuffled back into the deck, and a hand that runs out mid-turn is filled up
// again. operation is only for a card with a choice, whichever it is played as: 'PLUS' or 'MINUS'
// for a ±, 'TIMES' or 'DIVIDE' for a ×÷.

// `value` is what the pile is at with the card on it.
const placeOnBuildPile = (state, card, buildPile, value, events) => {
    if (card.hasTag('special')) {
        card.state.playedAs = value;
    }
    state.zones.move(card.id, buildPileZoneId(buildPile), events);
};

// Clears the pile when the play completed it or emptied it, from what the play made of it (see
// playResult).
const settleBuildPile = (state, buildPile, { value, isComplete }, events) => {
    const cardIds = state.zones.cardsIn(buildPileZoneId(buildPile));
    if (isComplete) {
        // A card that went past 12 stays behind as the start of the next pile: a +2 on 11 is its 1.
        const finishedCardIds = value === TOP_NUMBER ? cardIds : cardIds.slice(0, -1);
        shuffleIntoDeck(state, finishedCardIds, events);
        events.emit('buildPileCleared', { pileNumber: buildPile });
        return;
    }
    if (value === 0) {
        shuffleIntoDeck(state, cardIds, events);
    }
};

// Returns how many cards were drawn.
const refillEmptyHand = (state, playerId, events) => {
    if (!isHandEmpty(state, playerId)) {
        return 0;
    }
    return fillHand(state, playerId, events);
};

const playCardAction = {
    type: 'playCard',
    guards: [isTurnOwner, phases.guard, buildPileExists, cardIsPlayable, cardFitsBuildPile, choiceIsMade],
    apply(state, command, events) {
        const { playerId, cardId, buildPile, operation } = command;
        const card = state.cards.get(cardId);
        dropUndoRequest(state, events);
        const isFromStock = state.zones.whereIs(cardId) === stockZoneId(playerId);
        const play = recordPlay(state, cardId, buildPile);

        const result = playResult(buildPileValue(state, buildPile), definitionPlayed(card.definition, operation));
        placeOnBuildPile(state, card, buildPile, result.value, events);
        state.turn.madeProgress = true;

        if (state.zones.count(stockZoneId(playerId)) === 0) {
            state.winnerId = playerId;
            return;
        }

        settleBuildPile(state, buildPile, result, events);
        const drawn = refillEmptyHand(state, playerId, events);

        const showsNewCards = isFromStock || drawn > 0;
        if (showsNewCards) {
            forgetPlays(state);
        } else {
            state.turn.undoablePlays = [...state.turn.undoablePlays, play];
        }
    },
};

export { playCardAction };
