import { assert } from 'chai';
import { GameRuntime } from '@play/core';
import { playCount } from '../src/index.js';

// Shared test setup for PlayCount. Each test builds its table through GameRuntime and then
// arranges cards on the live state (getStateForTests), skipping the rules.

const NO_EVENTS = { emit() {} };

const startPlayCount = (overrides = {}) => {
    return GameRuntime.create(playCount, { players: [1, 2], seed: 'playcount', ...overrides });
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

const playCard = (runtime, playerId, cardId, buildPile) => {
    return runtime.dispatch({ type: 'playCard', playerId, cardId, buildPile });
};

const discard = (runtime, playerId, cardId, discardPile) => {
    return runtime.dispatch({ type: 'discard', playerId, cardId, discardPile });
};

const endTurn = (runtime, playerId) => {
    return runtime.dispatch({ type: 'endTurn', playerId });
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
    startPlayCount,
    seatPlayers,
    moveCardForTests,
    emptyZoneForTests,
    buildPileForTests,
    setHandForTests,
    playCard,
    discard,
    endTurn,
    expectOk,
    expectRefused,
    shownCardIds,
};
