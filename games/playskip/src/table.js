import { Card, defineZones } from '@play/core';

// PlaySkip's cards and zones: everything about the table that isn't a rule.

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

// How many of each step card the host's deck starts with. An ordinary card moves a pile on by 1,
// so a +2 runs one ahead and a -1 falls two behind: two +2s for every -1 keep the average move at
// exactly 1, and piles complete as often as without them. 12 and 6 make them as common as wilds,
// a tenth of the deck.
const PLUS_2_COPIES = 12;
const MINUS_1_COPIES = 6;

// The most copies of one card a host may put in the deck.
const MAX_COPIES = 40;

// 'NUMBER_1' .. 'NUMBER_12' carry their number; a WILD stands for whatever number the build
// pile it is played on needs. A step card goes on any build pile and moves its value by `step`.
const numberKey = (number) => {
    return `NUMBER_${number}`;
};

const buildCardDefinitions = () => {
    const definitions = {};
    for (let number = 1; number <= TOP_NUMBER; number += 1) {
        definitions[numberKey(number)] = { number };
    }
    definitions.WILD = { tags: ['wild'] };
    definitions.PLUS_2 = { tags: ['step'], step: 2 };
    definitions.MINUS_1 = { tags: ['step'], step: -1 };
    return definitions;
};

// 12 copies of each number (144) and 18 wilds: 162 cards. The step cards only join them when the
// host turns them on (see deckListFor).
const buildDefaultDeck = () => {
    const deck = {};
    for (let number = 1; number <= TOP_NUMBER; number += 1) {
        deck[numberKey(number)] = COPIES_OF_EACH_NUMBER;
    }
    deck.WILD = WILD_COPIES;
    deck.PLUS_2 = PLUS_2_COPIES;
    deck.MINUS_1 = MINUS_1_COPIES;
    return deck;
};

const CARD_DEFINITIONS = buildCardDefinitions();
const DEFAULT_DECK = buildDefaultDeck();
// The deck without step cards.
const DECK_SIZE = TOP_NUMBER * COPIES_OF_EACH_NUMBER + WILD_COPIES;

// The cards a match is played with, from its options: { KEY: count }. Always in the order of
// CARD_DEFINITIONS, so card ids don't depend on the order the host's counts arrive in.
const deckListFor = ({ stepCards, deck }) => {
    const deckList = {};
    for (const [key, definition] of Object.entries(CARD_DEFINITIONS)) {
        const isStepCard = definition.step !== undefined;
        if (!isStepCard || stepCards) {
            deckList[key] = deck[key];
        }
    }
    return deckList;
};

// Whether the card goes on any build pile, whatever number the pile needs.
const fitsAnyPile = (card) => {
    return card.hasTag('wild') || card.hasTag('step');
};

// A wild or a step card remembers, in its state bag, the number it was played as (null anywhere
// but a build pile), so every view of a build pile shows what each card counts as.
const createCard = (id, key, definition) => {
    const card = new Card(id, key, definition);
    if (fitsAnyPile(card)) {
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
    DEFAULT_DECK,
    DECK_SIZE,
    MAX_COPIES,
    deckListFor,
    fitsAnyPile,
    createCard,
    zoneLayout,
    buildPileZoneId,
    handZoneId,
    stockZoneId,
    discardPileZoneId,
};
