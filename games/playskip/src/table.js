import { Card, defineZones } from '@play/core';
import { TOP_NUMBER, specialCardsIn } from './specialCards.js';

// PlaySkip's cards and zones: everything about the table that isn't a rule.

// --- Numbers ----------------------------------------------------------

const BUILD_PILE_COUNT = 4;

// --- Cards ------------------------------------------------------------

const COPIES_OF_EACH_NUMBER = 12;
const WILD_COPIES = 18;

// The special cards the host's deck starts with. An ordinary card moves a pile on by 1, so a +2
// runs one ahead and a -1 falls two behind: two +2s for every -1 keep the average move at exactly
// 1, and piles complete as often as without them. 12 and 6 make them as common as wilds, a tenth
// of the deck.
const PLUS_2_COPIES = 12;
const MINUS_1_COPIES = 6;

const numberKey = (number) => {
    return `NUMBER_${number}`;
};

// The cards every deck counts. 'NUMBER_1' .. 'NUMBER_12' carry their number; a WILD stands for
// whatever number the build pile it is played on needs.
const buildOrdinaryCards = () => {
    const definitions = {};
    for (let number = 1; number <= TOP_NUMBER; number += 1) {
        definitions[numberKey(number)] = { number };
    }
    definitions.WILD = { tags: ['wild'] };
    return definitions;
};

// 12 copies of each number (144) and 18 wilds: 162 cards. The special cards only join them when
// the host turns them on (see deckListFor).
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

const ORDINARY_CARDS = buildOrdinaryCards();
const DEFAULT_DECK = buildDefaultDeck();
// The deck without special cards.
const DECK_SIZE = TOP_NUMBER * COPIES_OF_EACH_NUMBER + WILD_COPIES;

// The cards a match is played with, from its options: { KEY: count }. Always the ordinary cards
// and then the special ones, each in their own fixed order, so card ids don't depend on the order
// the host's counts arrive in.
const deckListFor = ({ stepCards, deck }) => {
    const keys = Object.keys(ORDINARY_CARDS);
    if (stepCards) {
        keys.push(...specialCardsIn(deck).map(card => card.key));
    }

    const deckList = {};
    for (const key of keys) {
        deckList[key] = deck[key];
    }
    return deckList;
};

// The definition of every card in a deck list. A special card changes a build pile's value by its
// operation and amount (see specialCards.js).
const cardDefinitionsFor = (deckList) => {
    const definitions = { ...ORDINARY_CARDS };
    for (const { key, operation, amount } of specialCardsIn(deckList)) {
        definitions[key] = { tags: ['special'], operation, amount };
    }
    return definitions;
};

// Whether the card has no number of its own, so what it counts as on a build pile is up to the play.
const hasNoNumber = (card) => {
    return card.hasTag('wild') || card.hasTag('special');
};

// A wild or a special card remembers, in its state bag, the number it was played as (null
// anywhere but a build pile), so every view of a build pile shows what each card counts as.
const createCard = (id, key, definition) => {
    const card = new Card(id, key, definition);
    if (hasNoNumber(card)) {
        card.state.playedAs = null;
    }
    return card;
};

// --- Zones ------------------------------------------------------------

//   deck                 face down; drawn from. Cleared build piles are shuffled back in.
//   build:1 .. build:4   the shared build piles, face up
//   hand:<id>            only its owner sees it
//   stock:<id>           dealt face down; only the top card shows. Empty it to win.
//   discard:<id>:1 ..    each player's own discard piles, face up; only the top is playable. Setup
//                        makes them, since the match's options say how many there are.
const zoneLayout = defineZones({
    deck: { visibility: 'hidden' },
    build: { visibility: 'public', count: BUILD_PILE_COUNT },
    hand: { visibility: 'owner', perPlayer: true },
    stock: { visibility: 'topCard', perPlayer: true },
    discard: { visibility: 'public', dynamic: true },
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
    BUILD_PILE_COUNT,
    ORDINARY_CARDS,
    DEFAULT_DECK,
    DECK_SIZE,
    deckListFor,
    cardDefinitionsFor,
    hasNoNumber,
    createCard,
    zoneLayout,
    buildPileZoneId,
    handZoneId,
    stockZoneId,
    discardPileZoneId,
};
