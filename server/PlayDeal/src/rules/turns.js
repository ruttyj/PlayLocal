const { Event } = require('../protocol/events');
const { Stage } = require('../protocol/stages');
const { Phase, currentPhase } = require('./phases');

// Turn rules shared by several actions: shuffling, dealing, drawing, starting turns and
// counting actions. Each takes the GameState and the command's EventLog.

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

// One card at a time around the table, in turn order, as a dealer would.
const dealStartingHands = (state, events) => {
    for (let round = 0; round < state.settings.startingHandSize; round += 1) {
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

// The player after the current one in join order, wrapping round to the first.
const nextPlayerId = (state) => {
    const playerIds = state.players.ids();
    const currentIndex = playerIds.indexOf(state.turn.playerId);
    return playerIds[(currentIndex + 1) % playerIds.length];
};

// Called by dispatch after every accepted command, so there is never a "between turns" state
// (A1). A finished game keeps its last turn.
const startNextTurnIfDone = (state, events) => {
    const isPlaying = state.status.stage === Stage.PLAYING;
    if (!isPlaying || currentPhase(state) !== Phase.DONE) {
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

module.exports = {
    shuffleDeckUnlessFixed,
    drawFromDeck,
    dealStartingHands,
    turnDrawCount,
    startTurn,
    startNextTurnIfDone,
    useAction,
};
