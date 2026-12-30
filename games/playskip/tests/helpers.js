import { assert } from 'chai';
import { GameRuntime } from '@play/core';
import { playSkip } from '../src/index.js';

// Shared test setup for PlaySkip. Each test builds its table through GameRuntime and then
// arranges cards on the live state (getStateForTests), skipping the rules.

const NO_EVENTS = { emit() {} };

const startPlaySkip = (overrides = {}) => {
    return GameRuntime.create(playSkip, { players: [1, 2], seed: 'playskip', ...overrides });
};

// Player ids 1 .. count, in turn order.
const seatPlayers = (count) => {
    const players = [];
    for (let playerId = 1; playerId <= count; playerId += 1) {
        players.push(playerId);
    }
    return players;
};

// --- Arranging the table ----------------------------------------------

// Moves the first card with this key found in fromZoneId on top of toZoneId. Returns its id.
const moveCardForTests = (runtime, key, fromZoneId, toZoneId) => {
    const state = runtime.getStateForTests();
    for (const cardId of state.zones.cardsIn(fromZoneId)) {
        if (state.cards.get(cardId).key === key) {
            state.zones.move(cardId, toZoneId, NO_EVENTS);
            return cardId;
        }
    }
    throw new Error(`No ${key} in ${fromZoneId}`);
};

// Moves every card in fromZoneId to toZoneId.
const emptyZoneForTests = (runtime, fromZoneId, toZoneId) => {
    const state = runtime.getStateForTests();
    for (const cardId of state.zones.cardsIn(fromZoneId)) {
        state.zones.move(cardId, toZoneId, NO_EVENTS);
    }
};

// Builds a build pile from the deck up to the number given: buildPileForTests(runtime, 2, 5)
// puts 1, 2, 3, 4, 5 on build:2.
const buildPileForTests = (runtime, buildPile, upTo) => {
    for (let number = 1; number <= upTo; number += 1) {
        moveCardForTests(runtime, `NUMBER_${number}`, 'deck', `build:${buildPile}`);
    }
};

// The player's hand is swapped for exactly these cards (keys), taken from the deck.
const setHandForTests = (runtime, playerId, keys) => {
    emptyZoneForTests(runtime, `hand:${playerId}`, 'deck');
    const cardIds = [];
    for (const key of keys) {
        cardIds.push(moveCardForTests(runtime, key, 'deck', `hand:${playerId}`));
    }
    return cardIds;
};

// --- Commands ---------------------------------------------------------

// operation: how a ± or ×÷ is played. The command for any other card has none.
const playCard = (runtime, playerId, cardId, buildPile, operation) => {
    const command = { type: 'playCard', playerId, cardId, buildPile };
    if (operation !== undefined) {
        command.operation = operation;
    }
    return runtime.dispatch(command);
};

const discard = (runtime, playerId, cardId, discardPile) => {
    return runtime.dispatch({ type: 'discard', playerId, cardId, discardPile });
};

const endTurn = (runtime, playerId) => {
    return runtime.dispatch({ type: 'endTurn', playerId });
};

const askUndo = (runtime, playerId) => {
    return runtime.dispatch({ type: 'askUndo', playerId });
};

// Answers the open request. cardId is the card it is about, unless a test sends another.
const answerUndo = (runtime, playerId, approve, cardId = runtime.view(playerId).undoRequest?.card.id) => {
    return runtime.dispatch({ type: 'answerUndo', playerId, cardId, approve });
};

const expectOk = (result) => {
    assert.isTrue(result.ok, JSON.stringify(result.error));
    return result;
};

const expectRefused = (result, code) => {
    assert.isFalse(result.ok, 'expected the command to be refused');
    assert.equal(result.error.code, code, result.error.message);
    return result;
};

// --- Reading views ----------------------------------------------------

// Every card id shown anywhere in a view, found by walking it.
const shownCardIds = (value, found = []) => {
    if (Array.isArray(value)) {
        for (const item of value) {
            shownCardIds(item, found);
        }
        return found;
    }
    if (typeof value !== 'object' || value === null) {
        return found;
    }
    if ('id' in value && 'key' in value) {
        found.push(value.id);
        return found;
    }
    for (const [field, child] of Object.entries(value)) {
        if (field !== 'definitions') {
            shownCardIds(child, found);
        }
    }
    return found;
};

export {
    NO_EVENTS,
    startPlaySkip,
    seatPlayers,
    moveCardForTests,
    emptyZoneForTests,
    buildPileForTests,
    setHandForTests,
    playCard,
    discard,
    endTurn,
    askUndo,
    answerUndo,
    expectOk,
    expectRefused,
    shownCardIds,
};
