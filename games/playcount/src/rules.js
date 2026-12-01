import {
    TOP_NUMBER,
    BUILD_PILE_COUNT,
    DISCARD_PILE_COUNT,
    buildPileZoneId,
    handZoneId,
    stockZoneId,
    discardPileZoneId,
} from './table.js';

// Facts about the table that guards, actions, views and legalActions all read.

// --- Build piles ------------------------------------------------------

// The number a build pile has reached: 0 when empty. Every card on a build pile is exactly one
// more than the card below it, starting from 1, so the count is the number on top.
const buildPileValue = (state, pileNumber) => {
    return state.zones.count(buildPileZoneId(pileNumber));
};

const neededNumber = (state, pileNumber) => {
    return buildPileValue(state, pileNumber) + 1;
};

const isBuildPileNumber = (value) => {
    return Number.isInteger(value) && value >= 1 && value <= BUILD_PILE_COUNT;
};

const isDiscardPileNumber = (value) => {
    return Number.isInteger(value) && value >= 1 && value <= DISCARD_PILE_COUNT;
};

// Whether the card may go on the build pile: a wild always fits, a number only when it is the
// one the pile needs. A full pile is cleared straight away, so it never needs more than 12.
const cardFits = (state, cardId, pileNumber) => {
    const card = state.cards.get(cardId);
    if (card.hasTag('wild')) {
        return true;
    }
    return card.definition.number === neededNumber(state, pileNumber);
};

const isBuildPileFull = (state, pileNumber) => {
    return buildPileValue(state, pileNumber) >= TOP_NUMBER;
};

// --- Playable cards ---------------------------------------------------

// Every card the player may play, with the zone it is in: [{ zoneId, cardId }, ...]. That is
// every card in their hand, then the top card of their stock pile and of each discard pile.
const playableCards = (state, playerId) => {
    const handId = handZoneId(playerId);
    const cards = state.zones.cardsIn(handId).map(cardId => ({ zoneId: handId, cardId }));

    const pileZoneIds = [stockZoneId(playerId)];
    for (let pileNumber = 1; pileNumber <= DISCARD_PILE_COUNT; pileNumber += 1) {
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
    isBuildPileFull,
    isPlayableBy,
    possiblePlays,
    isHandEmpty,
    isGameOver,
};
