import { test } from 'node:test';
import assert from 'node:assert/strict';

import { errorMessage } from '../src/renderer/errorMessage.js';
import { describeHosting, isServerUp, isSessionRunning, isStartingUp } from '../src/renderer/hostingStatus.js';
import { describeResumeLink, describeRoom, describeTotals, formatRoomCode, isLinkCurrent } from '../src/renderer/roomList.js';

const ALL_STATUSES = ['idle', 'starting-server', 'starting-tunnel', 'waiting-for-link', 'hosting', 'tunnel-restarting', 'stopping', 'failed'];

// --- Hosting status ---

test('every status has a status line', () => {
    for (const status of ALL_STATUSES) {
        const line = describeHosting({ status, url: null, retry: null });
        assert.equal(typeof line.label, 'string', status);
        assert.ok(['off', 'busy', 'ok', 'warn', 'error'].includes(line.tone), status);
    }
});

test('a tunnel restart says which attempt it is on', () => {
    const line = describeHosting({ status: 'tunnel-restarting', url: null, retry: { attempt: 2, maxRetries: 3 } });

    assert.match(line.label, /attempt 2 of 3/);
    assert.equal(line.tone, 'warn');
});

test('only a link that works says friends can join', () => {
    const url = 'https://calm-river-1234.trycloudflare.com';
    const waiting = describeHosting({ status: 'waiting-for-link', url: null, retry: null });
    const unchecked = describeHosting({ status: 'waiting-for-link', url, retry: null });
    const ready = describeHosting({ status: 'hosting', url, retry: null });

    assert.equal(waiting.label, 'Cloudflare is still setting up your link; this can take several minutes');
    assert.equal(waiting.tone, 'busy');
    assert.match(unchecked.label, /couldn't be checked/);
    assert.equal(unchecked.tone, 'warn');
    assert.match(ready.label, /friends can join/);
    assert.equal(ready.tone, 'ok');
});

test('the session counts as running from the server start until it stops', () => {
    const running = ALL_STATUSES.filter(isSessionRunning);

    assert.deepEqual(running, ['starting-server', 'starting-tunnel', 'waiting-for-link', 'hosting', 'tunnel-restarting']);
});

test('the server is up once it answered, until the session stops', () => {
    const up = ALL_STATUSES.filter(isServerUp);

    assert.deepEqual(up, ['starting-tunnel', 'waiting-for-link', 'hosting', 'tunnel-restarting']);
});

test('hosting counts as starting up until the tunnel is open', () => {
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

// --- Way-back links ---

const LINK = {
    url: 'https://calm-river-1234.trycloudflare.com/r/ABCD?resume=p1.secret',
    tunnelUrl: 'https://calm-river-1234.trycloudflare.com',
    lifetimeMs: 30 * 60 * 1000,
    expiresAt: new Date(2026, 0, 1, 21, 45).getTime(),
};

test('a way-back link counts only on the address it was made on', () => {
    assert.equal(isLinkCurrent(null, null), false);
    assert.equal(isLinkCurrent(LINK, LINK.tunnelUrl), true);
    assert.equal(isLinkCurrent(LINK, null), false);
    assert.equal(isLinkCurrent(LINK, 'https://bold-lake-5678.trycloudflare.com'), false);

    const localLink = { ...LINK, tunnelUrl: null };
    assert.equal(isLinkCurrent(localLink, null), true);
    assert.equal(isLinkCurrent(localLink, LINK.tunnelUrl), false);
});

test('describeResumeLink says how long the link works and who it makes you', () => {
    const text = describeResumeLink(LINK, 'Mia');

    // "9:45 PM" or "21:45", as the computer writes times.
    assert.match(text, /^Works once, for 30 minutes, until \S*:45.*\. Whoever opens it plays as Mia/);
    assert.doesNotMatch(text, /this computer/);
    assert.match(describeResumeLink({ ...LINK, tunnelUrl: null }, 'Mia'), /only opens on this computer/);
});

// --- Errors ---

test('errorMessage drops Electron\'s IPC wrapper', () => {
    const wrapped = new Error("Error invoking remote method 'launcher:save-settings': TypeError: preferredPort must be a whole number");

    assert.equal(errorMessage(wrapped), 'preferredPort must be a whole number');
    assert.equal(errorMessage(new Error('plain')), 'plain');
    assert.equal(errorMessage('text'), 'text');
});
