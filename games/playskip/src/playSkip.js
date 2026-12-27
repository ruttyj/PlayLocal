import { defineGame, defineActions, CardStore, ZoneStore, EventLog } from '@play/core';
import {
    HAND_SIZE,
    CARD_DEFINITIONS,
    DEFAULT_DECK,
    MAX_COPIES,
    createCard,
    deckListFor,
    zoneLayout,
    stockZoneId,
} from './table.js';
import { legalMoves } from './legalMoves.js';
import { dealOne } from './deck.js';
import { phases, startTurn } from './turns.js';
import { outcome } from './outcome.js';
import { view } from './view.js';
import { playCardAction } from './actions/playCard.js';
import { discardAction } from './actions/discard.js';
import { endTurnAction } from './actions/endTurn.js';

// PlaySkip: a race to empty your stock pile. Each player has a stock pile with its top card
// face up, a hand, and four face-up discard piles. Four shared build piles climb 1, 2, ... 12
// (a wild counts as whatever number is needed) and are shuffled back into the deck when they
// reach 12. The host may add step cards (+2 and -1), which go on any build pile and move its value
// round modulo 12. On your turn your hand is filled to five; play as many cards as you like from your
// hand or the tops of your stock and discard piles onto the build piles (an emptied hand is
// filled to five again), then end the turn by discarding one hand card onto one of your
// discard piles. Whoever empties their stock pile first wins.
//
// Rules are in turns.js (the turn and when a match is blocked), actions/ (each command) and
// outcome.js (who wins).

// --- Options ----------------------------------------------------------

const MIN_PLAYERS = 2;
const MAX_STOCK_SIZE = 30;

// stockSize: cards dealt to each stock pile. null deals the usual amount for the table: 30
//   for two to four players, 20 for five or six.
// stepCards: whether the +2 and -1 cards are in the deck.
// deck: how many copies of each card there are, by key. The step cards' counts wait here,
//   unused, while stepCards is off.
const DEFAULT_OPTIONS = { stockSize: null, stepCards: false, deck: DEFAULT_DECK };

const stockSizeFor = (options, playerCount) => {
    if (options.stockSize !== null) {
        return options.stockSize;
    }
    if (playerCount <= 4) {
        return 30;
    }
    return 20;
};

const isWholeNumberIn = (value, min, max) => {
    return Number.isInteger(value) && value >= min && value <= max;
};

// deck must count every card once, and nothing else. null when it does.
const whyDeckIsWrong = (deck) => {
    if (typeof deck !== 'object' || deck === null) {
        return 'deck must be an object of card counts';
    }
    for (const key of Object.keys(deck)) {
        if (!Object.hasOwn(DEFAULT_DECK, key)) {
            return `deck has no card "${key}"`;
        }
    }
    for (const key of Object.keys(DEFAULT_DECK)) {
        if (!isWholeNumberIn(deck[key], 0, MAX_COPIES)) {
            return `deck needs a whole number of ${key} cards from 0 to ${MAX_COPIES}`;
        }
    }
    return null;
};

// The deck must deal every stock pile and the first hand. null when it can.
const whyDeckIsTooSmall = (options, playerCount) => {
    const stockSize = stockSizeFor(options, playerCount);
    const cardsNeeded = stockSize * playerCount + HAND_SIZE;
    let deckSize = 0;
    for (const count of Object.values(deckListFor(options))) {
        deckSize += count;
    }

    if (cardsNeeded > deckSize) {
        return `stockSize ${stockSize} needs ${cardsNeeded} cards for ${playerCount} players, but the deck has ${deckSize}`;
    }
    return null;
};

// playerCount is missing when a lobby checks the options before the players are known: the deck
// must then be enough for the smallest table, and is checked again once the count is given
// (GameRuntime.create always gives it).
const validateOptions = (options, { playerCount = MIN_PLAYERS } = {}) => {
    const { stockSize, stepCards, deck } = options;
    if (stockSize !== null && !isWholeNumberIn(stockSize, 1, MAX_STOCK_SIZE)) {
        return `stockSize must be null or a whole number from 1 to ${MAX_STOCK_SIZE}`;
    }
    if (typeof stepCards !== 'boolean') {
        return 'stepCards must be true or false';
    }
    return whyDeckIsWrong(deck) ?? whyDeckIsTooSmall(options, playerCount);
};

// --- Setup ------------------------------------------------------------

const placeShuffledDeck = (state, events) => {
    for (const cardId of state.cards.ids()) {
        state.zones.move(cardId, 'deck', events);
    }
    state.zones.shuffle('deck', state.rng);
};

// Each stock pile is dealt one card at a time around the table, face down.
const dealStockPiles = (state, stockSize, events) => {
    for (let round = 0; round < stockSize; round += 1) {
        for (const playerId of state.players) {
            dealOne(state, stockZoneId(playerId), events);
        }
    }
};

// The runtime's first settle enters the draw phase, which fills the first player's hand.
const setup = ({ players, options, rng }) => {
    const stockSize = stockSizeFor(options, players.length);

    const state = {
        rng,
        players: [...players],
        cards: new CardStore(CARD_DEFINITIONS, deckListFor(options), createCard),
        zones: new ZoneStore(),
        turn: null,
        winnerId: null,
        isBlocked: false,
        turnsWithoutProgress: 0,
    };
    const setupEvents = new EventLog();

    zoneLayout.addSharedZones(state.zones);
    for (const playerId of players) {
        zoneLayout.addPlayerZones(state.zones, playerId);
    }
    placeShuffledDeck(state, setupEvents);
    dealStockPiles(state, stockSize, setupEvents);
    startTurn(state, players[0], setupEvents);
    return state;
};

// --- Definition -------------------------------------------------------

const playSkip = defineGame({
    id: 'playskip',
    name: 'PlaySkip',
    version: 2,
    minPlayers: MIN_PLAYERS,
    maxPlayers: 6,
    defaultOptions: DEFAULT_OPTIONS,
    validateOptions,
    setup,
    actions: defineActions([playCardAction, discardAction, endTurnAction]),
    phases,
    view,
    legalMoves,
    outcome,
    redactEvents: zoneLayout.redactEvents,
});

export { playSkip };
