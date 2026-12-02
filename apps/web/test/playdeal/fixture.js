// A real PlayDeal match for the table's tests: the engine (through @play/core's GameRuntime)
// with the cards laid out as a test describes, so every view and legalMoves list the table
// gets is one the server would send.
import { EventLog, GameRuntime } from '@play/core';
import { playDeal } from '@play/game-playdeal';

// --- Laying out cards ----------------------------------------------------------

function findCard(state, key, takenIds) {
    for (const card of state.cards.all()) {
        const isFree = !takenIds.has(card.id) && state.zones.whereIs(card.id) === 'deck';
        if (card.key === key && isFree) {
            return card.id;
        }
    }
    throw new Error(`No free "${key}" card in the deck`);
}

function moveKeys(state, keys, zoneId, takenIds) {
    const quiet = new EventLog();
    const ids = [];
    for (const key of keys) {
        const cardId = findCard(state, key, takenIds);
        takenIds.add(cardId);
        state.zones.move(cardId, zoneId, quiet);
        ids.push(cardId);
    }
    return ids;
}

// The dealt hands go back to the deck so a layout starts from an empty table.
function emptyHands(state, players) {
    const quiet = new EventLog();
    for (const playerId of players) {
        for (const cardId of [...state.zones.cardsIn(`hand:${playerId}`)]) {
            state.zones.move(cardId, 'deck', quiet);
        }
    }
}

function placeCollections(state, collectionsByPlayer, takenIds) {
    for (const [playerId, keyLists] of Object.entries(collectionsByPlayer ?? {})) {
        for (const keys of keyLists) {
            const collectionId = state.collections.create(Number(playerId));
            const zoneId = `collection:${collectionId}`;
            state.zones.addZone(zoneId);
            moveKeys(state, keys, zoneId, takenIds);
        }
    }
}

/**
 * A started match, player 1 to move. layout:
 *   players      player ids (default [1, 2])
 *   hands, banks { playerId: ['CARD_KEY', ...] }
 *   collections  { playerId: [['CARD_KEY', ...], ...] }
 *   drawn        true to start in the action phase
 *   options      match options
 * Returns { runtime, state }.
 */
export function buildMatch(layout = {}) {
    const players = layout.players ?? [1, 2];
    const runtime = GameRuntime.create(playDeal, { players, options: layout.options ?? {}, seed: 'table-test' });
    const state = runtime.getStateForTests();
    emptyHands(state, players);

    const takenIds = new Set();
    for (const [playerId, keys] of Object.entries(layout.hands ?? {})) {
        moveKeys(state, keys, `hand:${playerId}`, takenIds);
    }
    for (const [playerId, keys] of Object.entries(layout.banks ?? {})) {
        moveKeys(state, keys, `bank:${playerId}`, takenIds);
    }
    placeCollections(state, layout.collections, takenIds);

    if (layout.drawn) {
        state.turn.hasDrawn = true;
    }
    return { runtime, state };
}

/** The MatchUpdate this seat would get now, with the events of the last command. */
export function matchUpdate(runtime, seat, events = [], commandCount = 0) {
    return {
        matchId: 'm1',
        gameId: 'playdeal',
        seat,
        events: playDeal.redactEvents(events, seat),
        view: runtime.view(seat),
        legalActions: runtime.legalActions(seat),
        legalMoves: runtime.legalMoves(seat),
        outcome: runtime.outcome(),
        commandCount,
    };
}

/** The id of the first card with this key in the zone. */
export function cardIdIn(state, zoneId, key) {
    for (const cardId of state.zones.cardsIn(zoneId)) {
        if (state.cards.get(cardId).key === key) {
            return cardId;
        }
    }
    throw new Error(`No "${key}" in ${zoneId}`);
}

export const PLAYERS = [
    { seat: 1, playerId: 'p1', name: 'Jo', color: '#5b6bff', online: true },
    { seat: 2, playerId: 'p2', name: 'Mia', color: '#ff7a59', online: true },
    { seat: 3, playerId: 'p3', name: 'Raf', color: '#2fa86b', online: true },
    { seat: 4, playerId: 'p4', name: 'Tess', color: '#e0b030', online: true },
    { seat: 5, playerId: 'p5', name: 'Ola', color: '#3fb7d0', online: false },
];

/** The players prop for a table seen from `seat`. */
export function playersFor(seat, count = 2) {
    return PLAYERS.slice(0, count).map((player) => ({ ...player, isMe: player.seat === seat }));
}
