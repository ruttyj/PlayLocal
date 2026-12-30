import { defineGame, defineActions, CardStore, ZoneStore, EventLog } from '@play/core';
import {
    ORDINARY_CARDS,
    DEFAULT_DECK,
    createCard,
    deckListFor,
    cardDefinitionsFor,
    zoneLayout,
    stockZoneId,
    discardPileZoneId,
} from './table.js';
import { ACTION_CARDS, MAX_DECK_SIZE, actionKeysIn, parseSpecialKey, replaceWilds } from './specialCards.js';
import { legalMoves } from './legalMoves.js';
import { dealOne } from './deck.js';
import { phases, startTurn } from './turns.js';
import { outcome } from './outcome.js';
import { view } from './view.js';
import { playCardAction } from './actions/playCard.js';
import { playSwapAction, finishSwapAction } from './actions/swap.js';
import { discardAction } from './actions/discard.js';
import { endTurnAction } from './actions/endTurn.js';
import { askUndoAction } from './actions/askUndo.js';
import { answerUndoAction } from './actions/answerUndo.js';

// PlaySkip: a race to empty your stock pile. Each player has a stock pile with its top card
// face up, a hand, and face-up discard piles. Four shared build piles climb 1, 2, ... 12
// (a +1 goes on any of them and moves it on by 1) and are shuffled back into the deck when they
// reach 12. The host may add more special cards (+2, -1, ×3, ÷2, ...), which change a build pile's
// value, round modulo 12, whatever it is at (but × and ÷ don't go on an empty pile). A ±2 is a +2 or
// a -2, and a ×÷2 a ×2 or a ÷2, as its player chooses. On your turn your hand is filled up;
// play as many cards as you like from your hand or the tops of your stock and discard piles onto the build piles (an emptied hand
// is filled up again), then end the turn by discarding one hand card onto one of your discard piles.
// An optional Swap goes on the action pile and lets you redraw cards from your remaining hand, then goes back into the deck.
// Whoever empties their stock pile first wins. The host sets how many cards a hand is filled to and
// how many discard piles each player has. A build that showed no new cards, and a discard until the
// next player makes a move, can be taken back when all the other players approve.
//
// Rules are in turns.js (the turn and when a match is blocked), actions/ (each command), undo.js
// (what can be taken back, and how) and outcome.js (who wins).

// --- Options ----------------------------------------------------------

const MIN_PLAYERS = 2;
const MAX_STOCK_SIZE = 100;
const MAX_HAND_SIZE = 10;
const MAX_DISCARD_PILES = 6;

// stockSize: cards dealt to each stock pile. null deals the usual amount for the table: 30
//   for two to four players, 20 for five or six.
// handSize: cards a hand is filled to at the start of a turn, and again when it empties mid-turn.
// discardPiles: discard piles each player has.
// stepCards: whether the deck's optional arithmetic and action cards are played with. The name is from
//   when +2 and -1 were the only ones; saved presets and matches still use it.
// deck: how many copies of each card there are, by key: every ordinary card (0 leaves one out) and
//   whichever special cards the host adds. The special cards' counts wait here, unused, while
//   stepCards is off.
const DEFAULT_OPTIONS = {
    stockSize: null,
    handSize: 5,
    discardPiles: 4,
    stepCards: false,
    deck: DEFAULT_DECK,
};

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

// The deck must count every ordinary card and may also count special and action cards.
const whyDeckIsWrong = (deck) => {
    if (typeof deck !== 'object' || deck === null) {
        return 'deck must be an object of card counts';
    }
    for (const key of Object.keys(deck)) {
        const isCard = Object.hasOwn(ORDINARY_CARDS, key)
            || Object.hasOwn(ACTION_CARDS, key)
            || parseSpecialKey(key) !== null;
        if (!isCard) {
            return `deck has no card "${key}"`;
        }
    }
    for (const key of Object.keys({ ...ORDINARY_CARDS, ...deck })) {
        if (!isWholeNumberIn(deck[key], 0, MAX_DECK_SIZE)) {
            return `deck needs a whole number of ${key} cards from 0 to ${MAX_DECK_SIZE}`;
        }
    }
    return null;
};

// The cards dealt from must fill every stock pile and the first hand, and not pass the most a deck
// may hold. null when they do.
const whyDeckSizeIsWrong = (options, playerCount) => {
    let deckSize = 0;
    for (const count of Object.values(deckListFor(options))) {
        deckSize += count;
    }
    if (deckSize > MAX_DECK_SIZE) {
        return `deck has ${deckSize} cards, and the most is ${MAX_DECK_SIZE}`;
    }

    const stockSize = stockSizeFor(options, playerCount);
    const cardsNeeded = stockSize * playerCount + options.handSize;
    if (cardsNeeded > deckSize) {
        return `stockSize ${stockSize} with handSize ${options.handSize} needs ${cardsNeeded} cards `
            + `for ${playerCount} players, but the deck has ${deckSize}`;
    }
    return null;
};

// playerCount is missing when a lobby checks the options before the players are known: the deck
// must then be enough for the smallest table, and is checked again once the count is given
// (GameRuntime.create always gives it).
const validateOptions = (options, { playerCount = MIN_PLAYERS } = {}) => {
    const { stockSize, handSize, discardPiles, stepCards } = options;
    if (stockSize !== null && !isWholeNumberIn(stockSize, 1, MAX_STOCK_SIZE)) {
        return `stockSize must be null or a whole number from 1 to ${MAX_STOCK_SIZE}`;
    }
    if (!isWholeNumberIn(handSize, 1, MAX_HAND_SIZE)) {
        return `handSize must be a whole number from 1 to ${MAX_HAND_SIZE}`;
    }
    if (!isWholeNumberIn(discardPiles, 1, MAX_DISCARD_PILES)) {
        return `discardPiles must be a whole number from 1 to ${MAX_DISCARD_PILES}`;
    }
    if (typeof stepCards !== 'boolean') {
        return 'stepCards must be true or false';
    }
    const { deck } = replaceWilds(options);
    return whyDeckIsWrong(deck) ?? whyDeckSizeIsWrong(options, playerCount);
};

// --- Setup ------------------------------------------------------------

const addDiscardPiles = (state, playerId) => {
    for (let pileNumber = 1; pileNumber <= state.settings.discardPiles; pileNumber += 1) {
        state.zones.addZone(discardPileZoneId(playerId, pileNumber));
    }
};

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
    const { handSize, discardPiles } = options;
    const stockSize = stockSizeFor(options, players.length);
    const deckList = deckListFor(options);

    const state = {
        rng,
        settings: { handSize, discardPiles },
        players: [...players],
        cards: new CardStore(cardDefinitionsFor(deckList), deckList, createCard),
        zones: new ZoneStore(),
        turn: null,
        winnerId: null,
        isBlocked: false,
        turnsWithoutProgress: 0,
    };
    const setupEvents = new EventLog();

    zoneLayout.addSharedZones(state.zones);
    if (actionKeysIn(deckList).length > 0) {
        state.zones.addZone('action');
    }
    for (const playerId of players) {
        zoneLayout.addPlayerZones(state.zones, playerId);
        addDiscardPiles(state, playerId);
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
    version: 3,
    minPlayers: MIN_PLAYERS,
    maxPlayers: 6,
    defaultOptions: DEFAULT_OPTIONS,
    validateOptions,
    setup,
    actions: defineActions([
        playCardAction, playSwapAction, finishSwapAction, discardAction, endTurnAction, askUndoAction, answerUndoAction,
    ]),
    phases,
    view,
    legalMoves,
    outcome,
    redactEvents: zoneLayout.redactEvents,
});

export { playSkip };
