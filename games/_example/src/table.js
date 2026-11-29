import { Card, defineZones } from '@play/core';

// Climb's cards and zones: everything about the table that isn't a rule.

// --- Cards ------------------------------------------------------------

// The build pile climbs 1 -> TOP_NUMBER, then is cleared.
const TOP_NUMBER = 6;

// Numbered cards 1-6, and wilds that stand for whatever number the build pile needs.
const CARD_DEFINITIONS = {
    ONE: { number: 1 },
    TWO: { number: 2 },
    THREE: { number: 3 },
    FOUR: { number: 4 },
    FIVE: { number: 5 },
    SIX: { number: 6 },
    WILD: { tags: ['wild'] },
};

const DECK_LIST = { ONE: 6, TWO: 6, THREE: 6, FOUR: 6, FIVE: 6, SIX: 6, WILD: 6 };

// A wild remembers, in its state bag, the number it was played as (null in hand or deck), so
// every view of the build pile shows what it counts as.
const createCard = (id, key, definition) => {
    const card = new Card(id, key, definition);
    if (card.hasTag('wild')) {
        card.state.playedAs = null;
    }
    return card;
};

// --- Zones ------------------------------------------------------------

//   deck        face down; drawn from
//   build       the shared pile everyone climbs
//   spent       a cleared build pile, face down until it is shuffled back into the deck
//   hand:<id>   only its owner sees it
//   stock:<id>  dealt face down; only the top card shows. Empty it to win.
const zoneLayout = defineZones({
    deck: { visibility: 'hidden' },
    build: { visibility: 'public' },
    spent: { visibility: 'hidden' },
    hand: { visibility: 'owner', perPlayer: true },
    stock: { visibility: 'topCard', perPlayer: true },
});

export { TOP_NUMBER, CARD_DEFINITIONS, DECK_LIST, createCard, zoneLayout };
