import { test } from 'node:test';
import assert from 'node:assert/strict';

import { errorMessage } from '../src/renderer/errorMessage.js';
import { describeHosting, isServerUp, isSessionRunning, isStartingUp } from '../src/renderer/hostingStatus.js';
import { describeRoom, describeTotals, formatRoomCode } from '../src/renderer/roomList.js';

const ALL_STATUSES = ['idle', 'starting-server', 'starting-tunnel', 'hosting', 'tunnel-restarting', 'stopping', 'failed'];

// --- Hosting status ---

test('every status has a status line', () => {
    for (const status of ALL_STATUSES) {
        const line = describeHosting({ status, retry: null });
        assert.equal(typeof line.label, 'string', status);
        assert.ok(['off', 'busy', 'ok', 'warn', 'error'].includes(line.tone), status);
    }
});

test('a tunnel restart says which attempt it is on', () => {
    const line = describeHosting({ status: 'tunnel-restarting', retry: { attempt: 2, maxRetries: 3 } });

    assert.match(line.label, /attempt 2 of 3/);
    assert.equal(line.tone, 'warn');
});

test('the session counts as running from the server start until it stops', () => {
    const running = ALL_STATUSES.filter(isSessionRunning);

    assert.deepEqual(running, ['starting-server', 'starting-tunnel', 'hosting', 'tunnel-restarting']);
});

test('the server is up once it answered, until the session stops', () => {
    const up = ALL_STATUSES.filter(isServerUp);

    assert.deepEqual(up, ['starting-tunnel', 'hosting', 'tunnel-restarting']);
});

test('hosting counts as starting up until the share link is open', () => {
    const starting = ALL_STATUSES.filter(isStartingUp);

    assert.deepEqual(starting, ['starting-server', 'starting-tunnel']);
});

// --- Rooms ---

const ROOM = {
    id: 'r1',
    code: 'ABCDEFGH',
    gameId: 'playdeal',
    gameName: 'PlayDeal',
    status: 'playing',
    players: 1,
    online: 1,
    matchStatus: 'active',
};

test('formatRoomCode splits an eight-letter code in two', () => {
    assert.equal(formatRoomCode('ABCDEFGH'), 'ABCD-EFGH');
    assert.equal(formatRoomCode('ABC'), 'ABC');
});

test('describeRoom words the game, status and player counts', () => {
    assert.deepEqual(describeRoom(ROOM), {
        title: 'PlayDeal',
        code: 'ABCD-EFGH',
        status: 'Playing',
        players: '1 player, 1 online',
    });
    assert.equal(describeRoom({ ...ROOM, status: 'closing' }).status, 'closing');
});

test('describeTotals counts rooms and players', () => {
    assert.equal(describeTotals([]), '0 rooms, 0 players');
    assert.equal(describeTotals([ROOM, { ...ROOM, players: 3 }]), '2 rooms, 4 players');
});

// --- Errors ---

test('errorMessage drops Electron\'s IPC wrapper', () => {
    const wrapped = new Error("Error invoking remote method 'launcher:save-settings': TypeError: preferredPort must be a whole number");

    assert.equal(errorMessage(wrapped), 'preferredPort must be a whole number');
    assert.equal(errorMessage(new Error('plain')), 'plain');
    assert.equal(errorMessage('text'), 'text');
});
