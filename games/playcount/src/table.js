import { Card, defineZones } from '@play/core';

// PlayCount's cards and zones: everything about the table that isn't a rule.

// --- Numbers ----------------------------------------------------------

// A build pile climbs 1 -> TOP_NUMBER, then is cleared.
const TOP_NUMBER = 12;

// Hands are filled to this many cards at the start of a turn, and again whenever one empties
// mid-turn.
const HAND_SIZE = 5;

const BUILD_PILE_COUNT = 4;
const DISCARD_PILE_COUNT = 4;

// --- Cards ------------------------------------------------------------

const COPIES_OF_EACH_NUMBER = 12;
const WILD_COPIES = 18;

// 'NUMBER_1' .. 'NUMBER_12' carry their number; a WILD stands for whatever number the build
// pile it is played on needs.
const numberKey = (number) => {
    return `NUMBER_${number}`;
};

const buildCardDefinitions = () => {
    const definitions = {};
    for (let number = 1; number <= TOP_NUMBER; number += 1) {
        definitions[numberKey(number)] = { number };
    }
    definitions.WILD = { tags: ['wild'] };
    return definitions;
};

// 12 copies of each number (144) and 18 wilds: 162 cards.
const buildDeckList = () => {
    const deckList = {};
    for (let number = 1; number <= TOP_NUMBER; number += 1) {
        deckList[numberKey(number)] = COPIES_OF_EACH_NUMBER;
    }
    deckList.WILD = WILD_COPIES;
    return deckList;
};

const CARD_DEFINITIONS = buildCardDefinitions();
const DECK_LIST = buildDeckList();
const DECK_SIZE = TOP_NUMBER * COPIES_OF_EACH_NUMBER + WILD_COPIES;

// A wild remembers, in its state bag, the number it was played as (null anywhere but a build
// pile), so every view of a build pile shows what each card counts as.
const createCard = (id, key, definition) => {
    const card = new Card(id, key, definition);
    if (card.hasTag('wild')) {
        card.state.playedAs = null;
    }
    return card;
};

// --- Zones ------------------------------------------------------------

//   deck                 face down; drawn from. Cleared build piles are shuffled back in.
//   build:1 .. build:4   the shared build piles, face up
//   hand:<id>            only its owner sees it
//   stock:<id>           dealt face down; only the top card shows. Empty it to win.
//   discard:<id>:1 .. 4  each player's own discard piles, face up; only the top is playable
const zoneLayout = defineZones({
    deck: { visibility: 'hidden' },
    build: { visibility: 'public', count: BUILD_PILE_COUNT },
    hand: { visibility: 'owner', perPlayer: true },
    stock: { visibility: 'topCard', perPlayer: true },
    discard: { visibility: 'public', perPlayer: true, count: DISCARD_PILE_COUNT },
});

const buildPileZoneId = (pileNumber) => {
    return `build:${pileNumber}`;
};

const handZoneId = (playerId) => {
    return `hand:${playerId}`;
};

const stockZoneId = (playerId) => {
    return `stock:${playerId}`;
};

const discardPileZoneId = (playerId, pileNumber) => {
    return `discard:${playerId}:${pileNumber}`;
};

export {
    TOP_NUMBER,
    HAND_SIZE,
    BUILD_PILE_COUNT,
    DISCARD_PILE_COUNT,
    CARD_DEFINITIONS,
    DECK_LIST,
    DECK_SIZE,
    createCard,
    zoneLayout,
    buildPileZoneId,
    handZoneId,
    stockZoneId,
    discardPileZoneId,
};
