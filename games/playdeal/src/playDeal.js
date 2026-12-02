import { defineGame, EventLog } from '@play/core';
import { DECKS } from './cards/decks.js';
import { Stage } from './protocol/stages.js';
import GameState, { DEFAULT_SETTINGS } from './state/GameState.js';
import { matchActions } from './actions/index.js';
import { turnPhases } from './rules/phases.js';
import { legalActions } from './rules/legalActions.js';
import { legalMoves } from './rules/legalMoves.js';
import { seatPlayer, startPlaying } from './rules/turns.js';
import { buildView } from './views/buildView.js';
import { zoneLayout } from './state/zones.js';

// PlayDeal as a GameDefinition (@play/core): what GameRuntime and the server drive.
// docs/plans/platform/core-contract.md describes the contract.

// --- Options ----------------------------------------------------------

// The rule settings a host may change, each a whole number in its range. The upper ends keep a
// host from making a match that never ends or a deal that loops for ages (a hand of 1e300).
// minPlayers isn't one of them: a hosted match checks the player count against the definition.
const NUMBER_OPTIONS = {
    startingHandSize: { min: 1, max: 20 },
    cardsDrawnPerTurn: { min: 1, max: 10 },
    cardsDrawnWithEmptyHand: { min: 1, max: 10 },
    actionsPerTurn: { min: 1, max: 10 },
    maxHandSize: { min: 1, max: 30 },
    setsToWin: { min: 1, max: 10 },
};

const defaultOptions = { deck: 'standard' };
for (const key of Object.keys(NUMBER_OPTIONS)) {
    defaultOptions[key] = DEFAULT_SETTINGS[key];
}

// The deck is named (a key of DECKS) so options stay small and readable in a save.
const validateOptions = (options) => {
    if (!Object.hasOwn(DECKS, options.deck)) {
        return `deck must be one of ${Object.keys(DECKS).join(', ')}`;
    }
    for (const [key, { min, max }] of Object.entries(NUMBER_OPTIONS)) {
        const value = options[key];
        const isInRange = Number.isInteger(value) && value >= min && value <= max;
        if (!isInRange) {
            return `${key} must be a whole number from ${min} to ${max}`;
        }
    }
    return null;
};

// --- Setup and outcome ------------------------------------------------

// Seats the players in the order given and starts the game: shuffled, dealt, and the first
// player's turn in the draw phase. Setting up isn't a command, so its events are dropped.
const setup = ({ players, options, rng }) => {
    const { deck, ...settings } = options;
    const state = new GameState({ rng, deckList: DECKS[deck], settings });
    const setupEvents = new EventLog();

    for (const playerId of players) {
        seatPlayer(state, playerId);
    }
    startPlaying(state, setupEvents);
    return state;
};

// The first player to complete setsToWin sets wins; nobody scores points.
const outcome = (state) => {
    if (state.status.stage !== Stage.FINISHED) {
        return null;
    }

    const winners = [];
    if (state.status.winnerId !== null) {
        winners.push(state.status.winnerId);
    }
    return { winners };
};

// --- Definition -------------------------------------------------------

const playDeal = defineGame({
    id: 'playdeal',
    name: 'PlayDeal',
    // Saves are replayed (E3), so a change to the rules can make an old save play out
    // differently. Bump this when that happens; loading refuses saves of another version.
    version: 2,
    minPlayers: 2,
    maxPlayers: 5,
    defaultOptions,
    validateOptions,
    setup,
    actions: matchActions,
    phases: turnPhases,
    view: buildView,
    legalMoves,
    // Kept as its own function: a hint per phase (a type can be listed with no card to use it
    // on yet), which the rules tests pin down.
    legalActions,
    outcome,
    redactEvents: zoneLayout.redactEvents,
});

export { playDeal };
