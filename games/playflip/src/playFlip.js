import { defineGame, CardStore, ZoneStore, RequestStore, EventLog } from '@play/core';
import { CARD_DEFINITIONS, DECK_LIST } from './cards.js';
import { zoneLayout, DECK } from './table.js';
import { startRound } from './round.js';
import { phases } from './phases.js';
import { actions } from './actions.js';
import { view } from './view.js';
import { legalMoves } from './legalMoves.js';

// PlayFlip: a push-your-luck card game. Each round every player is dealt one face-up card,
// then on your turn you hit (take another) or stay (bank what you have). A number you already
// hold busts you for the round. Lock In, Triple Draw and Lifeline cards push other players
// around. Seven different numbers is a Lucky Seven: the round ends at once and you score a
// bonus. Rounds go on, the dealer moving left, until someone reaches the target score at the
// end of a round; the highest total wins.
//
// state: { rng, players, options, cards, zones, requests, totals, round, lastRound, winners }
// (round.js describes state.round).

// --- Setup ------------------------------------------------------------

// The first dealer is the last player listed, so the first player listed takes the first card
// and the first turn. The runtime's first settle runs the opening deal.
const setup = ({ players, options, rng }) => {
    const state = {
        rng,
        players,
        options,
        cards: new CardStore(CARD_DEFINITIONS, DECK_LIST),
        zones: new ZoneStore(),
        requests: new RequestStore(),
        totals: {},
        round: null,
        lastRound: null,
        winners: null,
    };
    const setupEvents = new EventLog();

    zoneLayout.addSharedZones(state.zones);
    for (const playerId of players) {
        zoneLayout.addPlayerZones(state.zones, playerId);
        state.totals[playerId] = 0;
    }
    for (const cardId of state.cards.ids()) {
        state.zones.move(cardId, DECK, setupEvents);
    }
    state.zones.shuffle(DECK, rng);
    startRound(state, players[players.length - 1], setupEvents);
    return state;
};

// --- Definition -------------------------------------------------------

const outcome = (state) => {
    if (state.winners === null) {
        return null;
    }
    return { winners: [...state.winners], scores: { ...state.totals } };
};

// Each option is a whole number in its range. The upper ends keep a host from making a match
// that never ends (a target score of 1e300).
const NUMBER_OPTIONS = {
    targetScore: { min: 1, max: 1000 },
    luckySevenBonus: { min: 0, max: 100 },
};

const validateOptions = (options) => {
    for (const [key, { min, max }] of Object.entries(NUMBER_OPTIONS)) {
        const value = options[key];
        const isInRange = Number.isInteger(value) && value >= min && value <= max;
        if (!isInRange) {
            return `${key} must be a whole number from ${min} to ${max}`;
        }
    }
    return null;
};

const playFlip = defineGame({
    id: 'playflip',
    name: 'PlayFlip',
    version: 2,
    minPlayers: 2,
    maxPlayers: 8,
    defaultOptions: { targetScore: 200, luckySevenBonus: 15 },
    validateOptions,
    setup,
    actions,
    phases,
    view,
    legalMoves,
    outcome,
    redactEvents: zoneLayout.redactEvents,
});

export { playFlip };
