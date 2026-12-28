import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createRoomWatcher, readRoomSummaries } from '../src/main/roomWatcher.js';

const HOST_TOKEN = 'host-token-0123456789';

// A room as GET /api/host/rooms lists it (the server's HostRoomSummary).
const ROOM = {
    id: 'room-1',
    code: 'ABCDEFGH',
    gameId: 'playdeal',
    gameName: 'PlayDeal',
    status: 'lobby',
    players: 3,
    online: 2,
    members: [
        { playerId: 'p1', displayName: 'Mia', online: true },
        { playerId: 'p2', displayName: 'Jo', online: true },
        { playerId: 'p3', displayName: 'Raf', online: false },
    ],
    matchStatus: null,
};

// --- Fakes ---------------------------------------------------------------------------------

function flush() {
    return new Promise((resolve) => setImmediate(resolve));
}

/** Timers the test fires by hand. */
function createFakeTimers() {
    const pending = new Map();
    let nextHandle = 1;

    return {
        setTimeout(callback, ms) {
            const handle = nextHandle;
            nextHandle += 1;
            pending.set(handle, { callback, ms });
            return handle;
        },
        clearTimeout(handle) {
            pending.delete(handle);
        },
        count() {
            return pending.size;
        },
        delays() {
            return [...pending.values()].map((timer) => timer.ms);
        },
        fireAll() {
            const due = [...pending.values()];
            pending.clear();
            for (const timer of due) {
                timer.callback();
            }
        },
    };
}

function jsonResponse(status, body) {
    return {
        ok: status >= 200 && status < 300,
        status,
        json: async () => body,
    };
}

/**
 * A fake server: GET /api/host/rooms answers with `rooms` when the host token is sent as a
 * bearer token, else 403. `roomsAnswers` overrides the next answers in order.
 */
function createFakeServer() {
    const requests = [];
    const server = {
        rooms: [ROOM],
        roomsAnswers: [],
        requests,
        async fetch(url, init = {}) {
            requests.push({ url, init });
            const queued = server.roomsAnswers.shift();
            if (queued) {
                return queued();
            }
            if (init.headers?.authorization !== `Bearer ${HOST_TOKEN}`) {
                return jsonResponse(403, {});
            }
            return jsonResponse(200, { rooms: server.rooms });
        },
    };
    return server;
}

function createHarness(overrides = {}) {
    const server = createFakeServer();
    const timers = createFakeTimers();
    const watcher = createRoomWatcher({
        fetch: server.fetch,
        port: 7100,
        hostToken: HOST_TOKEN,
        intervalMs: 1000,
        timers,
        ...overrides,
    });
    const received = [];
    watcher.on('rooms', (rooms) => received.push(rooms));
    return { server, timers, watcher, received };
}

// --- Parsing -------------------------------------------------------------------------------

test('readRoomSummaries keeps the server\'s summaries as they are', () => {
    const withMatch = { ...ROOM, matchStatus: 'active' };

    assert.deepEqual(readRoomSummaries([withMatch]), [withMatch]);
});

test('readRoomSummaries copes with a missing list, entries without an id and odd fields', () => {
    assert.deepEqual(readRoomSummaries(undefined), []);
    assert.deepEqual(readRoomSummaries([null, { code: 'X' }]), []);

    const [odd] = readRoomSummaries([{ ...ROOM, gameName: undefined, players: -1, online: 'two', matchStatus: 7 }]);
    assert.equal(odd.gameName, 'playdeal');
    assert.equal(odd.players, 0);
    assert.equal(odd.online, 0);
    assert.equal(odd.matchStatus, null);
});

test('readRoomSummaries copes with missing and odd members', () => {
    const [without] = readRoomSummaries([{ ...ROOM, members: undefined }]);
    assert.deepEqual(without.members, []);

    const [odd] = readRoomSummaries([{ ...ROOM, members: [null, { displayName: 'No id' }, { playerId: 'p1', online: 'yes' }] }]);
    assert.deepEqual(odd.members, [{ playerId: 'p1', displayName: 'undefined', online: false }]);
});

// --- Polling -------------------------------------------------------------------------------

test('start lists the rooms from the host route with the host token, without signing in', async () => {
    const { server, watcher, received } = createHarness();

    watcher.start();
    await flush();

    assert.equal(server.requests.length, 1);
    const [list] = server.requests;
    assert.equal(list.url, 'http://127.0.0.1:7100/api/host/rooms');
    assert.equal(list.init.headers.authorization, `Bearer ${HOST_TOKEN}`);
    assert.equal(list.init.headers.cookie, undefined);
    assert.deepEqual(received, [[ROOM]]);
});

test('later polls run every interval', async () => {
    const { timers, watcher, received } = createHarness();
    watcher.start();
    await flush();

    assert.deepEqual(timers.delays(), [1000]);
    timers.fireAll();
    await flush();

    assert.equal(received.length, 2);
});

test('a refused or failed poll emits nothing and keeps polling', async () => {
    const { server, timers, watcher, received } = createHarness();
    server.roomsAnswers.push(async () => jsonResponse(403, {}));
    server.roomsAnswers.push(async () => {
        throw new Error('ECONNRESET');
    });

    watcher.start();
    await flush();
    timers.fireAll();
    await flush();
    assert.deepEqual(received, []);
    assert.equal(timers.count(), 1);

    timers.fireAll();
    await flush();
    assert.equal(received.length, 1);
});

test('stop cancels the next poll and drops one in flight', async () => {
    const { server, timers, watcher, received } = createHarness();
    let answer;
    server.roomsAnswers.push(() => new Promise((resolve) => {
        answer = resolve;
    }));

    watcher.start();
    await flush();
    watcher.stop();
    answer(jsonResponse(200, { rooms: [ROOM] }));
    await flush();

    assert.deepEqual(received, []);
    assert.equal(timers.count(), 0);
});

test('start twice polls once; start after stop polls again', async () => {
    const { timers, watcher, received } = createHarness();

    watcher.start();
    watcher.start();
    await flush();
    assert.equal(received.length, 1);
    assert.equal(timers.count(), 1);

    watcher.stop();
    watcher.start();
    await flush();
    assert.equal(received.length, 2);
    assert.equal(timers.count(), 1);
});
