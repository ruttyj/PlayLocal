import {
    BUILD_PILE_COUNT,
    buildPileZoneId,
    handZoneId,
    stockZoneId,
    discardPileZoneId,
    hasNoNumber,
} from './table.js';
import { OPERATIONS } from './specialCards.js';

// Facts about the table that guards, actions, views and legalActions all read.

// --- Build piles ------------------------------------------------------

// The number a build pile has reached: what its top card counts as, or 0 when empty.
const buildPileValue = (state, pileNumber) => {
    const topCardId = state.zones.topCard(buildPileZoneId(pileNumber));
    if (topCardId === null) {
        return 0;
    }

    const card = state.cards.get(topCardId);
    if (hasNoNumber(card)) {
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

// Whether the card may go on the build pile: a wild always fits, a number only when it is the one
// the pile needs, and a special card on any pile, though its operation may rule out an empty one. A
// full pile is cleared straight away, so it never needs more than 12.
const cardFits = (state, cardId, pileNumber) => {
    const card = state.cards.get(cardId);
    if (card.hasTag('special')) {
        const isPileEmpty = buildPileValue(state, pileNumber) === 0;
        return !isPileEmpty || OPERATIONS[card.definition.operation].fitsEmptyPile;
    }
    return card.hasTag('wild') || card.definition.number === neededNumber(state, pileNumber);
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

// Every card the player could play right now, with each build pile it fits:
// [{ zoneId, cardId, pileNumber }, ...], where zoneId is where the card is now.
const possiblePlays = (state, playerId) => {
    const plays = [];
    for (const { zoneId, cardId } of playableCards(state, playerId)) {
        for (let pileNumber = 1; pileNumber <= BUILD_PILE_COUNT; pileNumber += 1) {
            if (cardFits(state, cardId, pileNumber)) {
                plays.push({ zoneId, cardId, pileNumber });
            }
        }
    }
    return plays;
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
    isHandEmpty,
    isGameOver,
};
