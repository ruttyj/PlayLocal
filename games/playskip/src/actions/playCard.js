import { TOP_NUMBER, buildPileZoneId, fitsAnyPile, stockZoneId } from '../table.js';
import { buildPileValue, stepOf, valueAfterStep, isHandEmpty } from '../rules.js';
import { fillHand, shuffleIntoDeck } from '../deck.js';
import { phases } from '../turns.js';
import {
    isTurnOwner,
    buildPileExists,
    cardIsPlayable,
    cardFitsBuildPile,
} from '../guards.js';

// command: { type: 'playCard', playerId, cardId, buildPile }
// Plays a card from the hand, or the top of the stock pile or of a discard pile, onto a build
// pile. Emptying the stock pile wins at once. A build pile that reaches 12, or that a -1 takes
// back to 0, is shuffled back into the deck, and a hand that runs out mid-turn is filled to five
// again.

const placeOnBuildPile = (state, cardId, buildPile, events) => {
    const card = state.cards.get(cardId);
    if (fitsAnyPile(card)) {
        card.state.playedAs = valueAfterStep(buildPileValue(state, buildPile), stepOf(card));
    }
    state.zones.move(cardId, buildPileZoneId(buildPile), events);
};

// Clears the pile when the play completed it or emptied it. `reached` is the pile's value before
// the play plus the card's step, not yet wrapped: 13 when a +2 went past 12 from 11. That +2
// stays behind as the 1 of the next pile.
const settleBuildPile = (state, buildPile, reached, events) => {
    const cardIds = state.zones.cardsIn(buildPileZoneId(buildPile));
    if (reached === 0) {
        shuffleIntoDeck(state, cardIds, events);
        return;
    }
    if (reached < TOP_NUMBER) {
        return;
    }

    const finishedCardIds = reached > TOP_NUMBER ? cardIds.slice(0, -1) : cardIds;
    shuffleIntoDeck(state, finishedCardIds, events);
    events.emit('buildPileCleared', { pileNumber: buildPile });
};

const refillEmptyHand = (state, playerId, events) => {
    if (!isHandEmpty(state, playerId)) {
        return;
    }
    fillHand(state, playerId, events);
};

const playCardAction = {
    type: 'playCard',
    guards: [isTurnOwner, phases.guard, buildPileExists, cardIsPlayable, cardFitsBuildPile],
    apply(state, command, events) {
        const { playerId, cardId, buildPile } = command;
        const reached = buildPileValue(state, buildPile) + stepOf(state.cards.get(cardId));
        placeOnBuildPile(state, cardId, buildPile, events);
        state.turn.madeProgress = true;

        if (state.zones.count(stockZoneId(playerId)) === 0) {
            state.winnerId = playerId;
            return;
        }

        settleBuildPile(state, buildPile, reached, events);
        refillEmptyHand(state, playerId, events);
    },
};

export { playCardAction };
