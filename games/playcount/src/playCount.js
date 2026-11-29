import { defineGame, defineActions, CardStore, ZoneStore, EventLog } from '@play/core';
import {
    HAND_SIZE,
    CARD_DEFINITIONS,
    DECK_LIST,
    DECK_SIZE,
    createCard,
    zoneLayout,
    stockZoneId,
} from './table.js';
import { possiblePlays, isHandEmpty, isGameOver } from './rules.js';
import { dealOne } from './deck.js';
import { phases, startTurn } from './turns.js';
import { outcome } from './outcome.js';
import { view } from './view.js';
import { playCardAction } from './actions/playCard.js';
import { discardAction } from './actions/discard.js';
import { endTurnAction } from './actions/endTurn.js';

// PlayCount: a race to empty your stock pile. Each player has a stock pile with its top card
// face up, a hand, and four face-up discard piles. Four shared build piles climb 1, 2, ... 12
// (a wild counts as whatever number is needed) and are shuffled back into the deck when they
// reach 12. On your turn your hand is filled to five; play as many cards as you like from your
// hand or the tops of your stock and discard piles onto the build piles (an emptied hand is
// filled to five again), then end the turn by discarding one hand card onto one of your
// discard piles. Whoever empties their stock pile first wins.
//
// Rules are in turns.js (the turn and when a match is blocked), actions/ (each command) and
// outcome.js (who wins).

// --- Options ----------------------------------------------------------

const MAX_STOCK_SIZE = 30;

// stockSize: cards dealt to each stock pile. null deals the usual amount for the table: 30
// for two to four players, 20 for five or six.
const DEFAULT_OPTIONS = { stockSize: null };

const stockSizeFor = (options, playerCount) => {
    if (options.stockSize !== null) {
        return options.stockSize;
    }
    if (playerCount <= 4) {
        return 30;
    }
    return 20;
};

const validateOptions = (options) => {
    const { stockSize } = options;
    if (stockSize === null) {
        return null;
    }

    const isInRange = Number.isInteger(stockSize) && stockSize >= 1 && stockSize <= MAX_STOCK_SIZE;
    if (!isInRange) {
        return `stockSize must be null or a whole number from 1 to ${MAX_STOCK_SIZE}`;
    }
    return null;
};

// validateOptions doesn't know how many players there are, so the check that the deck can
// deal every stock pile and the first hand happens here.
const checkDeckIsBigEnough = (stockSize, playerCount) => {
    const cardsNeeded = stockSize * playerCount + HAND_SIZE;
    if (cardsNeeded > DECK_SIZE) {
        throw new Error(
            `stockSize ${stockSize} needs ${cardsNeeded} cards for ${playerCount} players, but the deck has ${DECK_SIZE}`,
        );
    }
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
    checkDeckIsBigEnough(stockSize, players.length);

    const state = {
        rng,
        players: [...players],
        cards: new CardStore(CARD_DEFINITIONS, DECK_LIST, createCard),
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

// --- Legal actions ----------------------------------------------------

// Whether each command the play phase allows can actually be sent by the player now.
const ACTION_IS_AVAILABLE = {
    playCard: (state, playerId) => possiblePlays(state, playerId).length > 0,
    discard: (state, playerId) => !isHandEmpty(state, playerId),
    endTurn: (state, playerId) => isHandEmpty(state, playerId),
};

// The command types the player could send now and have accepted: [] when it isn't their turn
// or the match is over.
const legalActions = (state, playerId) => {
    if (isGameOver(state) || state.turn.playerId !== playerId) {
        return [];
    }

    const available = [];
    for (const type of phases.allowedActions(state)) {
        if (ACTION_IS_AVAILABLE[type](state, playerId)) {
            available.push(type);
        }
    }
    return available;
};

// --- Definition -------------------------------------------------------

const playCount = defineGame({
    id: 'playcount',
    name: 'PlayCount',
    version: 1,
    minPlayers: 2,
    maxPlayers: 6,
    defaultOptions: DEFAULT_OPTIONS,
    validateOptions,
    setup,
    actions: defineActions([playCardAction, discardAction, endTurnAction]),
    phases,
    view,
    legalActions,
    outcome,
    redactEvents: zoneLayout.redactEvents,
});

export { playCount };
