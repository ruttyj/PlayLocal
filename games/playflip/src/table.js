import { defineZones } from '@play/core';
import { ActionId, isNumberCard, isActionCard } from './cards.js';

// PlayFlip's zones, and questions about what each player has in front of them.
//
// Every card on the table is face up, so only the deck is hidden:
//   deck       face down; drawn from
//   discard    face up; shuffled back into the deck when the deck runs out
//   line:<id>  the cards a player has taken this round, face up in front of them
const zoneLayout = defineZones({
    deck: { visibility: 'hidden' },
    discard: { visibility: 'public' },
    line: { visibility: 'public', perPlayer: true },
});

const DECK = 'deck';
const DISCARD = 'discard';

const lineZoneId = (playerId) => {
    return `line:${playerId}`;
};

// --- What a player holds ------------------------------------------------

// The Card objects in front of the player, oldest first.
const lineCards = (state, playerId) => {
    return state.zones.cardsIn(lineZoneId(playerId)).map(cardId => state.cards.get(cardId));
};

const numberCardsInLine = (state, playerId) => {
    return lineCards(state, playerId).filter(isNumberCard);
};

// The ids of the Lifelines the player holds. Normally zero or one: a second one is only there
// while its drawer chooses who to pass it to.
const lifelineIdsInLine = (state, playerId) => {
    const lifelineIds = [];
    for (const card of lineCards(state, playerId)) {
        if (isActionCard(card, ActionId.LIFELINE)) {
            lifelineIds.push(card.id);
        }
    }
    return lifelineIds;
};

const holdsLifeline = (state, playerId) => {
    return lifelineIdsInLine(state, playerId).length > 0;
};

export {
    zoneLayout,
    DECK,
    DISCARD,
    lineZoneId,
    lineCards,
    numberCardsInLine,
    lifelineIdsInLine,
    holdsLifeline,
};
