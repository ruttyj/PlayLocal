import { HAND_SIZE, buildPileZoneId, handZoneId } from './table.js';

// Moving cards between the deck and the rest of the table.
//
// A full build pile is shuffled straight back into the deck, so cleared cards never wait
// anywhere else: when the deck runs out, everything that could refill it is already in it.

// Moves the top card of the deck to the zone. Returns false when the deck is empty.
const dealOne = (state, toZoneId, events) => {
    const cardId = state.zones.topCard('deck');
    if (cardId === null) {
        return false;
    }

    state.zones.move(cardId, toZoneId, events);
    return true;
};

// Draws until the player holds HAND_SIZE cards or the deck is empty. Returns how many cards
// were drawn.
const fillHand = (state, playerId, events) => {
    const zoneId = handZoneId(playerId);
    let drawn = 0;
    while (state.zones.count(zoneId) < HAND_SIZE) {
        const dealt = dealOne(state, zoneId, events);
        if (!dealt) {
            break;
        }
        drawn += 1;
    }
    return drawn;
};

// Shuffles a full build pile back into the deck. Its wilds forget what they were played as,
// since they are wild again once drawn.
const clearBuildPile = (state, pileNumber, events) => {
    for (const cardId of state.zones.cardsIn(buildPileZoneId(pileNumber))) {
        const card = state.cards.get(cardId);
        if (card.hasTag('wild')) {
            card.state.playedAs = null;
        }
        state.zones.move(cardId, 'deck', events);
    }

    state.zones.shuffle('deck', state.rng);
    events.emit('buildPileCleared', { pileNumber });
};

export { dealOne, fillHand, clearBuildPile };
