import {
    BUILD_PILE_COUNT,
    buildPileZoneId,
    handZoneId,
    stockZoneId,
    discardPileZoneId,
} from './table.js';
import { fitsPile } from './specialCards.js';

// Facts about the table that guards, actions, views and legalActions all read.

// --- Build piles ------------------------------------------------------

// The number a build pile has reached: what its top card counts as, or 0 when empty.
const buildPileValue = (state, pileNumber) => {
    const topCardId = state.zones.topCard(buildPileZoneId(pileNumber));
    if (topCardId === null) {
        return 0;
    }

    const card = state.cards.get(topCardId);
    if (card.hasTag('special')) {
        return card.state.playedAs;
    }
    return card.definition.number;
};

const neededNumber = (state, pileNumber) => {
    return buildPileValue(state, pileNumber) + 1;
};

const isBuildPileNumber = (value) => {
    return Number.isInteger(value) && value >= 1 && value <= BUILD_PILE_COUNT;
};

const isDiscardPileNumber = (state, value) => {
    return Number.isInteger(value) && value >= 1 && value <= state.settings.discardPiles;
};

// Whether the card may go on the build pile (see fitsPile). A full pile is cleared straight away, so it
// never needs more than 12.
const cardFits = (state, cardId, pileNumber) => {
    return fitsPile(buildPileValue(state, pileNumber), state.cards.get(cardId).definition);
};

// --- Playable cards ---------------------------------------------------

// Every card the player may play, with the zone it is in: [{ zoneId, cardId }, ...]. That is
// every card in their hand, then the top card of their stock pile and of each discard pile.
const playableCards = (state, playerId) => {
    const handId = handZoneId(playerId);
    const cards = state.zones.cardsIn(handId).map(cardId => ({ zoneId: handId, cardId }));

    const pileZoneIds = [stockZoneId(playerId)];
    for (let pileNumber = 1; pileNumber <= state.settings.discardPiles; pileNumber += 1) {
        pileZoneIds.push(discardPileZoneId(playerId, pileNumber));
    }
    for (const zoneId of pileZoneIds) {
        const topCardId = state.zones.topCard(zoneId);
        if (topCardId !== null) {
            cards.push({ zoneId, cardId: topCardId });
        }
    }
    return cards;
};

const isPlayableBy = (state, playerId, cardId) => {
    return playableCards(state, playerId).some(card => card.cardId === cardId);
};

// A Swap goes to the action pile. Other plays name the build pile they fit.
const possiblePlays = (state, playerId) => {
    const plays = [];
    for (const { zoneId, cardId } of playableCards(state, playerId)) {
        if (state.cards.get(cardId).key === 'SWAP') {
            plays.push({ zoneId, cardId, action: 'playSwap' });
            continue;
        }
        for (let pileNumber = 1; pileNumber <= BUILD_PILE_COUNT; pileNumber += 1) {
            if (cardFits(state, cardId, pileNumber)) {
                plays.push({ zoneId, cardId, pileNumber });
            }
        }
    }
    return plays;
};

// Only offer exchanges the draw pile can cover before the old cards go back in.
const swapChoices = (state, playerId) => {
    const options = state.zones.cardsIn(handZoneId(playerId));
    const max = Math.min(options.length, state.zones.count('deck'));
    return { field: 'cardIds', kind: 'cards', options, min: 0, max };
};

const isHandEmpty = (state, playerId) => {
    return state.zones.count(handZoneId(playerId)) === 0;
};

const isGameOver = (state) => {
    return state.winnerId !== null || state.isBlocked;
};

export {
    buildPileValue,
    neededNumber,
    isBuildPileNumber,
    isDiscardPileNumber,
    cardFits,
    isPlayableBy,
    possiblePlays,
    swapChoices,
    isHandEmpty,
    isGameOver,
};
