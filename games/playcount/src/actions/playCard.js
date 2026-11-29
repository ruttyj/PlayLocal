import { buildPileZoneId, stockZoneId } from '../table.js';
import { neededNumber, isBuildPileFull, isHandEmpty } from '../rules.js';
import { fillHand, clearBuildPile } from '../deck.js';
import { phases } from '../turns.js';
import {
    isTurnOwner,
    buildPileExists,
    cardIsPlayable,
    cardFitsBuildPile,
} from '../guards.js';

// command: { type: 'playCard', playerId, cardId, buildPile }
// Plays a card from the hand, or the top of the stock pile or of a discard pile, onto a build
// pile. Emptying the stock pile wins at once. A build pile that reaches 12 is shuffled back
// into the deck, and a hand that runs out mid-turn is filled to five again.

const placeOnBuildPile = (state, cardId, buildPile, events) => {
    const card = state.cards.get(cardId);
    if (card.hasTag('wild')) {
        card.state.playedAs = neededNumber(state, buildPile);
    }
    state.zones.move(cardId, buildPileZoneId(buildPile), events);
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
        placeOnBuildPile(state, cardId, buildPile, events);
        state.turn.madeProgress = true;

        if (state.zones.count(stockZoneId(playerId)) === 0) {
            state.winnerId = playerId;
            return;
        }

        if (isBuildPileFull(state, buildPile)) {
            clearBuildPile(state, buildPile, events);
        }
        refillEmptyHand(state, playerId, events);
    },
};

export { playCardAction };
