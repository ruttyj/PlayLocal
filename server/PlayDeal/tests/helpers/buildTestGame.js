const PlayDealGame = require('../../src/PlayDealGame');
const EventLog = require('../../src/rules/EventLog');
const { combineDecks } = require('../../src/cards/buildCards');
const { Command } = require('../../src/protocol/commands');
const { expectOk } = require('./expectResult');

// Builds a started game with exactly the table a test describes (F2), using card keys instead
// of ids. layout:
//   players      how many players join (default 2)
//   deck         { CARD_KEY: count } of extra cards left in the deck
//   hands        { playerId: ['CARD_KEY', ...] }
//   banks        { playerId: ['CARD_KEY', ...] }
//   collections  { playerId: [['CARD_KEY', ...], ...] }, one key list per collection
//   drawn        true when player 1 has already drawn (the turn starts in the action phase)
//   settings     overrides the game settings
// Every card the layout names is created on top of the deck list. The game is not shuffled and
// nothing is dealt, so cards not placed stay in the deck in list order (the last one on top),
// which makes draws predictable. It's player 1's turn.
const buildTestGame = (layout = {}) => {
    const deckList = combineDecks(layout.deck || {}, countNamedKeys(layout));
    const game = new PlayDealGame({
        seed: 'test',
        deckList,
        settings: layout.settings,
        dealOnStart: false,
        shuffle: false,
    });

    joinPlayers(game, layout.players || 2);
    expectOk(game.dispatch({ type: Command.START_GAME }));

    const state = game.getStateForTests();
    placeInPlayerZones(state, layout.hands, 'hand');
    placeInPlayerZones(state, layout.banks, 'bank');
    placeCollections(state, layout.collections);

    if (layout.drawn) {
        state.turn.hasDrawn = true;
    }
    return game;
};

// --- Deck -------------------------------------------------------------

// Every key-list the layout names, flattened: hands, banks and each collection.
const namedKeyLists = (layout) => {
    const keyLists = [];
    keyLists.push(...Object.values(layout.hands || {}));
    keyLists.push(...Object.values(layout.banks || {}));
    for (const playerCollections of Object.values(layout.collections || {})) {
        keyLists.push(...playerCollections);
    }
    return keyLists;
};

// A deck list with one card for each time a key is named: ['CASH_1', 'CASH_1'] -> { CASH_1: 2 }.
const countNamedKeys = (layout) => {
    const counts = {};
    for (const keys of namedKeyLists(layout)) {
        for (const key of keys) {
            counts[key] = (counts[key] || 0) + 1;
        }
    }
    return counts;
};

// --- Placing cards ----------------------------------------------------

const joinPlayers = (game, playerCount) => {
    for (let joined = 0; joined < playerCount; joined += 1) {
        expectOk(game.dispatch({ type: Command.JOIN_GAME }));
    }
};

// The first card with this key still in the deck (from the bottom). Taking from the bottom
// leaves the top of the deck, which draws come from, as the layout's own deck list.
const takeFromDeck = (state, key) => {
    for (const cardId of state.zones.cardsIn('deck')) {
        if (state.cards.get(cardId).key === key) {
            return cardId;
        }
    }
    throw new Error(`No "${key}" card left in the deck`);
};

// Setting up isn't a command, so the cardMoved events are dropped.
const moveKeysTo = (state, keys, zoneId) => {
    const setupEvents = new EventLog();
    for (const key of keys) {
        state.zones.move(takeFromDeck(state, key), zoneId, setupEvents);
    }
};

// keysByPlayer: { playerId: ['CARD_KEY', ...] }, zoneKind: 'hand' or 'bank'.
const placeInPlayerZones = (state, keysByPlayer, zoneKind) => {
    for (const [playerId, keys] of Object.entries(keysByPlayer || {})) {
        moveKeysTo(state, keys, `${zoneKind}:${playerId}`);
    }
};

// Wild cards keep their first set; flip them in the test if a collection needs another.
const placeCollections = (state, collectionsByPlayer) => {
    for (const [playerId, keyLists] of Object.entries(collectionsByPlayer || {})) {
        for (const keys of keyLists) {
            const collectionId = state.collections.create(Number(playerId));
            const zoneId = `collection:${collectionId}`;
            state.zones.addZone(zoneId);
            moveKeysTo(state, keys, zoneId);
        }
    }
};

module.exports = { buildTestGame };
