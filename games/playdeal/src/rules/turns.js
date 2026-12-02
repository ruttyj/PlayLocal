import { Event } from '../protocol/events.js';
import { Stage } from '../protocol/stages.js';
import { zoneLayout } from '../state/zones.js';

// Turn rules shared by several actions and by setup: shuffling, dealing, drawing, seating
// players, starting the game and its turns, and counting actions. Each takes the GameState and
// the command's EventLog.

// Played cards end up here; they go back into the deck when it runs out.
const PLAYED_PILE_IDS = ['active', 'discard'];

// --- Deck -------------------------------------------------------------

// A deck built for a test (setup.shuffle false) keeps its list order, so draws are predictable.
const shuffleDeckUnlessFixed = (state) => {
    if (state.setup.shuffle) {
        state.zones.shuffle('deck', state.rng);
    }
};

// Puts the played piles back into the deck and shuffles it.
const refillDeck = (state, events) => {
    for (const zoneId of PLAYED_PILE_IDS) {
        for (const cardId of state.zones.cardsIn(zoneId)) {
            state.zones.move(cardId, 'deck', events);
        }
    }
    shuffleDeckUnlessFixed(state);
};

// Moves up to count cards from the top of the deck into the player's hand, refilling the deck
// when it runs out. When the deck and the played piles are all empty, the player gets fewer.
const drawFromDeck = (state, playerId, count, events) => {
    for (let drawn = 0; drawn < count; drawn += 1) {
        if (state.zones.count('deck') === 0) {
            refillDeck(state, events);
        }

        const cardId = state.zones.topCard('deck');
        if (cardId === null) {
            return;
        }
        state.zones.move(cardId, `hand:${playerId}`, events);
    }
};

// Whether there is nothing left to draw: the deck and every played pile are empty.
const isOutOfCards = (state) => {
    for (const zoneId of ['deck', ...PLAYED_PILE_IDS]) {
        if (state.zones.count(zoneId) > 0) {
            return false;
        }
    }
    return true;
};

// One card at a time around the table, in turn order, as a dealer would. Stops early once
// the cards run out, so a huge startingHandSize can't keep it looping for nothing.
const dealStartingHands = (state, events) => {
    for (let round = 0; round < state.settings.startingHandSize; round += 1) {
        if (isOutOfCards(state)) {
            return;
        }
        for (const playerId of state.players.ids()) {
            drawFromDeck(state, playerId, 1, events);
        }
    }
};

// A player who starts their turn with an empty hand draws more (D1).
const turnDrawCount = (state, playerId) => {
    const isHandEmpty = state.zones.count(`hand:${playerId}`) === 0;
    if (isHandEmpty) {
        return state.settings.cardsDrawnWithEmptyHand;
    }
    return state.settings.cardsDrawnPerTurn;
};

// --- Turns ------------------------------------------------------------

const startTurn = (state, playerId, events) => {
    state.turn = {
        playerId,
        hasDrawn: false,
        actionsUsed: 0,
        wantsToEnd: false,
    };
    events.emit(Event.TURN_STARTED, { playerId });
};

// The player after the current one in seat order, wrapping round to the first.
const nextPlayerId = (state) => {
    const playerIds = state.players.ids();
    const currentIndex = playerIds.indexOf(state.turn.playerId);
    return playerIds[(currentIndex + 1) % playerIds.length];
};

// The done phase's onEnter (rules/phases.js): the phase machine calls it as soon as a turn
// reaches done, in the same dispatch, so there is never a "between turns" state (A1).
// A finished game keeps its last turn.
const startNextTurn = (state, events) => {
    if (state.status.stage !== Stage.PLAYING) {
        return;
    }
    startTurn(state, nextPlayerId(state), events);
};

// For actions that cost one of the turn's actions; free actions don't call it.
const useAction = (state, events) => {
    state.turn.actionsUsed += 1;
    events.emit(Event.ACTION_USED, {
        playerId: state.turn.playerId,
        actionsUsed: state.turn.actionsUsed,
    });
};

// --- Starting the game ------------------------------------------------

// Seats a player with an empty hand and bank, and returns their id. Without playerId the next
// free id is given out (joining the lobby); setup passes the ids the host chose.
const seatPlayer = (state, playerId) => {
    const seatedId = state.players.add(playerId);
    zoneLayout.addPlayerZones(state.zones, seatedId);
    return seatedId;
};

// Shuffles (unless the deck was built for a test), deals the opening hands when
// setup.dealOnStart, and starts the first player's turn in the draw phase.
const startPlaying = (state, events) => {
    state.status.stage = Stage.PLAYING;
    events.emit(Event.GAME_STARTED, { playerIds: state.players.ids() });

    shuffleDeckUnlessFixed(state);
    if (state.setup.dealOnStart) {
        dealStartingHands(state, events);
    }

    const firstPlayerId = state.players.ids()[0];
    startTurn(state, firstPlayerId, events);
};

export {
    drawFromDeck,
    turnDrawCount,
    startNextTurn,
    useAction,
    seatPlayer,
    startPlaying,
};
