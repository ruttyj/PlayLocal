// Hand-made PlayFlip views and events in the shapes games/playflip/src/view.js and events.js
// produce, for the table's tests.

export const DEFINITIONS = {
    NUMBER_0: { kind: 'number', name: '0', number: 0 },
    NUMBER_2: { kind: 'number', name: '2', number: 2 },
    NUMBER_3: { kind: 'number', name: '3', number: 3 },
    NUMBER_5: { kind: 'number', name: '5', number: 5 },
    NUMBER_7: { kind: 'number', name: '7', number: 7 },
    NUMBER_9: { kind: 'number', name: '9', number: 9 },
    NUMBER_12: { kind: 'number', name: '12', number: 12 },
    PLUS_4: { kind: 'modifier', name: '+4', bonus: 4 },
    TIMES_2: { kind: 'modifier', name: 'x2', multiplier: 2 },
    LOCK_IN: { kind: 'action', name: 'Lock In', action: 'lockIn' },
    TRIPLE_DRAW: { kind: 'action', name: 'Triple Draw', action: 'tripleDraw' },
    LIFELINE: { kind: 'action', name: 'Lifeline', action: 'lifeline' },
};

export function viewPlayer(playerId, extra = {}) {
    return { playerId, status: 'active', total: 0, roundScore: 0, numberCount: 0, hasLifeline: false, ...extra };
}

/**
 * A three-player view (seats 1, 2, 3) seen by `viewerId`; `lines` maps a player id to
 * [[id, key], ...]. Everything else can be overridden.
 */
export function makeView({ viewerId = 1, lines = {}, discard = [], deckCount = 80, players, round = {}, ...extra } = {}) {
    const zones = { deck: { count: deckCount }, discard: { count: discard.length, cards: toCards(discard) } };
    for (const playerId of [1, 2, 3]) {
        const cards = toCards(lines[playerId] ?? []);
        zones[`line:${playerId}`] = { count: cards.length, cards };
    }
    return {
        viewerId,
        phase: 'turn',
        zones,
        round: { number: 1, dealerId: 3, turnPlayerId: 1, luckySevenBy: null, ...round },
        players: players ?? [viewPlayer(1), viewPlayer(2), viewPlayer(3)],
        choice: null,
        deckRemaining: {},
        lastRound: null,
        winners: null,
        options: { targetScore: 200, luckySevenBonus: 15 },
        definitions: DEFINITIONS,
        ...extra,
    };
}

function toCards(pairs) {
    return pairs.map(([id, key]) => ({ id, key }));
}

export const PLAYERS = [
    { seat: 1, playerId: 'p-mia', name: 'Mia', color: '#5b6bff', online: true, isMe: true },
    { seat: 2, playerId: 'p-jo', name: 'Jo', color: '#2fb58a', online: true, isMe: false },
    { seat: 3, playerId: 'p-raf', name: 'Raf', color: '#f08a2c', online: true, isMe: false },
];

export function hitStayMoves(playerId) {
    return [
        { command: { type: 'hit', playerId }, targets: [], label: 'Hit' },
        { command: { type: 'stay', playerId }, targets: [], label: 'Stay' },
    ];
}

export function chooseMoves(chooserId, cardId, targetIds, label = 'Lock in') {
    return targetIds.map((targetPlayerId) => ({
        command: { type: 'chooseTarget', playerId: chooserId, requestId: 7, targetPlayerId },
        label,
        source: { zoneId: `line:${chooserId}`, cardId },
        targets: [{ playerId: targetPlayerId, zoneId: `line:${targetPlayerId}` }],
        requestId: 7,
    }));
}

export function moved(cardId, from, to) {
    return { type: 'cardMoved', cardId, from, to };
}
