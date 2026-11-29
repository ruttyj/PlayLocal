import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
    cookieHeaderFrom,
    createRoomWatcher,
    gameNamesFrom,
    LAUNCHER_DISPLAY_NAME,
    summarizeRooms,
} from '../src/main/roomWatcher.js';

const ROOM = {
    id: 'room-1',
    code: 'ABCDEFGH',
    gameId: 'playdeal',
    status: 'lobby',
    members: [
        { playerId: 'p1', online: true },
        { playerId: 'p2', online: false },
        { playerId: 'p3', online: true },
    ],
    match: null,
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

function jsonResponse(status, body, setCookies = []) {
    return {
        ok: status >= 200 && status < 300,
        status,
        headers: { getSetCookie: () => setCookies },
        json: async () => body,
    };
}

/**
 * A fake server: POST /api/identity sets two cookies, GET /api/rooms answers with `rooms` when
 * both are sent. `next` overrides the answer to the next GET /api/rooms.
 */
function createFakeServer() {
    const requests = [];
    const server = {
        rooms: [ROOM],
        identityStatus: 200,
        roomsAnswers: [],
        requests,
        async fetch(url, init = {}) {
            requests.push({ url, init });
            if (url.endsWith('/api/games')) {
                return jsonResponse(200, { games: [{ id: 'playdeal', name: 'PlayDeal' }] });
            }
            if (url.endsWith('/api/identity')) {
                return jsonResponse(server.identityStatus, {}, [
                    'play_id=guest.token; Path=/; HttpOnly; SameSite=Lax',
                    'play_host=hosthash; Path=/; HttpOnly',
                ]);
            }

            const queued = server.roomsAnswers.shift();
            if (queued) {
                return queued();
            }
            if (init.headers?.cookie !== 'play_id=guest.token; play_host=hosthash') {
                return jsonResponse(401, {});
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
        hostToken: 'host-token-0123456789',
        intervalMs: 1000,
        timers,
        ...overrides,
    });
    const received = [];
    watcher.on('rooms', (rooms) => received.push(rooms));
    return { server, timers, watcher, received };
}

// --- Parsing -------------------------------------------------------------------------------

test('cookieHeaderFrom keeps each cookie\'s name and value only', () => {
    const header = cookieHeaderFrom(['a=1; Path=/; HttpOnly', 'b=2', 'broken']);

    assert.equal(header, 'a=1; b=2');
});

test('summarizeRooms counts members and the ones online', () => {
    const summary = summarizeRooms([{ ...ROOM, match: { status: 'active' } }], gameNamesFrom([{ id: 'playdeal', name: 'PlayDeal' }]));

    assert.deepEqual(summary, [{
        id: 'room-1',
        code: 'ABCDEFGH',
        gameId: 'playdeal',
        gameName: 'PlayDeal',
        status: 'lobby',
        players: 3,
        online: 2,
        matchStatus: 'active',
    }]);
});

test('summarizeRooms copes with a missing list, members or game name', () => {
    assert.deepEqual(summarizeRooms(undefined), []);
    assert.equal(summarizeRooms([{ ...ROOM, members: undefined }])[0].players, 0);
    assert.equal(summarizeRooms([ROOM])[0].gameName, 'playdeal');
});

test('gameNamesFrom keeps well-formed games only', () => {
    const names = gameNamesFrom([{ id: 'a', name: 'Alpha' }, { id: 'b' }, null]);

    assert.deepEqual([...names], [['a', 'Alpha']]);
    assert.equal(gameNamesFrom(undefined).size, 0);
});

// --- Polling -------------------------------------------------------------------------------

test('start reads the games, signs in as the host, then lists the rooms with its cookies', async () => {
    const { server, watcher, received } = createHarness();

    watcher.start();
    await flush();

    const [games, signIn, list] = server.requests;
    assert.equal(games.url, 'http://127.0.0.1:7100/api/games');
    assert.equal(signIn.url, 'http://127.0.0.1:7100/api/identity');
    assert.equal(signIn.init.method, 'POST');
    assert.deepEqual(JSON.parse(signIn.init.body), {
        displayName: LAUNCHER_DISPLAY_NAME,
        hostToken: 'host-token-0123456789',
    });
    assert.equal(list.url, 'http://127.0.0.1:7100/api/rooms');
    assert.equal(received.length, 1);
    assert.equal(received[0][0].players, 3);
    assert.equal(received[0][0].gameName, 'PlayDeal');
});

test('later polls reuse the games and the sign-in, and run every interval', async () => {
    const { server, timers, watcher, received } = createHarness();
    watcher.start();
    await flush();

    assert.deepEqual(timers.delays(), [1000]);
    timers.fireAll();
    await flush();

    const signIns = server.requests.filter((request) => request.url.endsWith('/api/identity'));
    const gameReads = server.requests.filter((request) => request.url.endsWith('/api/games'));
    assert.equal(signIns.length, 1);
    assert.equal(gameReads.length, 1);
    assert.equal(received.length, 2);
});

test('a 401 signs in again on the next poll', async () => {
    const { server, timers, watcher, received } = createHarness();
    watcher.start();
    await flush();
    server.roomsAnswers.push(async () => jsonResponse(401, {}));

    timers.fireAll();
    await flush();
    assert.equal(received.length, 1);

    timers.fireAll();
    await flush();
    const signIns = server.requests.filter((request) => request.url.endsWith('/api/identity'));
    assert.equal(signIns.length, 2);
    assert.equal(received.length, 2);
});

test('a failed poll emits nothing and keeps polling', async () => {
    const { server, timers, watcher, received } = createHarness();
    server.roomsAnswers.push(async () => {
        throw new Error('ECONNRESET');
    });

    watcher.start();
    await flush();
    assert.deepEqual(received, []);
    assert.equal(timers.count(), 1);

    timers.fireAll();
    await flush();
    assert.equal(received.length, 1);
});

test('a refused sign-in emits nothing and tries again next time', async () => {
    const { server, timers, watcher, received } = createHarness();
    server.identityStatus = 403;

    watcher.start();
    await flush();
    assert.deepEqual(received, []);

    server.identityStatus = 200;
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
