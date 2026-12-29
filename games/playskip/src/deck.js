import { handZoneId } from './table.js';

// Moving cards between the deck and the rest of the table.
//
// Cards leaving a build pile are shuffled straight back into the deck, so they never wait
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

// Draws until the player holds the match's hand size or the deck is empty. Returns how many cards
// were drawn.
const fillHand = (state, playerId, events) => {
    const zoneId = handZoneId(playerId);
    let drawn = 0;
    while (state.zones.count(zoneId) < state.settings.handSize) {
        const dealt = dealOne(state, zoneId, events);
        if (!dealt) {
            break;
        }
        drawn += 1;
    }
    return drawn;
};

// Shuffles a cleared pile, or swapped-out cards and their Swap, back into the deck. Special cards forget what they were played
// as, since they are open again once drawn.
const shuffleIntoDeck = (state, cardIds, events) => {
    for (const cardId of cardIds) {
        const card = state.cards.get(cardId);
        if (card.hasTag('special')) {
            card.state.playedAs = null;
        }
        state.zones.move(cardId, 'deck', events);
    }

    state.zones.shuffle('deck', state.rng);
};

export { dealOne, fillHand, shuffleIntoDeck };
