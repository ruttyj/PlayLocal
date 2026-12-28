import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ERROR_CODE, LIMITS } from '@play/protocol';
import { HttpClient, startTestServer } from '../support/httpHarness.js';
import { TEST_HOST_TOKEN, makeDataDir, removeDataDir } from '../support/serviceFixture.js';

// Taking a seat over HTTP, on a database file, so that the server can restart in between.

let clock;
let dataDir;
let server;
beforeEach(async () => {
    clock = new Date('2026-01-01T12:00:00.000Z');
    dataDir = makeDataDir();
    server = await startServer();
});
afterEach(async () => {
    await server.close();
    removeDataDir(dataDir);
});

const startServer = () => startTestServer({ dataDir }, { now: () => clock });
const waitForFreeSeats = () => {
    clock = new Date(clock.getTime() + LIMITS.SEAT_FREE_AFTER_MS);
};

const newPlayer = async (displayName, hostToken) => {
    const client = new HttpClient(server.baseUrl);
    await client.identify(displayName, hostToken);
    return client;
};

/** A match between Hana and Gus. Returns { host, guest, roomId, code }. */
const startMatch = async () => {
    const host = await newPlayer('Hana', TEST_HOST_TOKEN);
    const guest = await newPlayer('Gus');
    const { id: roomId, code } = (await host.post('/api/rooms', { gameId: 'climb' })).body.room;
    await guest.post('/api/rooms/join', { code });
    await guest.post(`/api/rooms/${roomId}/actions/ready`, { ready: true });
    const started = await host.post(`/api/rooms/${roomId}/actions/start`);
    assert.equal(started.status, 200, JSON.stringify(started.body));
    return { host, guest, roomId, code };
};

describe('POST /api/rooms/take-seat', () => {
    it('seats the caller by the room\'s code, and the seat is still theirs after a restart', async () => {
        const { host, guest, roomId, code } = await startMatch();
        const newcomer = await newPlayer('Newcomer');
        waitForFreeSeats();
        const taken = await newcomer.post('/api/rooms/take-seat', { code: code.toLowerCase(), seat: 2 });
        assert.equal(taken.status, 200, JSON.stringify(taken.body));
        assert.equal(taken.body.room.id, roomId);
        const before = await newcomer.get(`/api/rooms/${roomId}/match`);

        await server.close();
        server = await startServer();
        for (const client of [host, guest, newcomer]) {
            client.baseUrl = server.baseUrl;
        }

        assert.equal(before.body.match.seat, 2);
        assert.deepEqual((await newcomer.get(`/api/rooms/${roomId}/match`)).body, before.body);
        const refused = await guest.post('/api/rooms/join', { code });
        assert.equal(refused.status, 409);
        assert.equal(refused.body.code, ERROR_CODE.SEAT_MOVED);

        // Nobody is back yet, and the server can't know since when, so it counts from its start.
        assert.deepEqual(refused.body.awaySeats, []);
        waitForFreeSeats();
        assert.deepEqual((await guest.post('/api/rooms/join', { code })).body.awaySeats, [
            { seat: 1, displayName: 'Hana' },
            { seat: 2, displayName: 'Newcomer' },
        ]);
    });

    it('needs a name, a room code that exists and a seat number', async () => {
        const { code } = await startMatch();
        const stranger = new HttpClient(server.baseUrl);
        assert.equal((await stranger.post('/api/rooms/take-seat', { code, seat: 2 })).status, 401);

        await stranger.identify('Stranger');
        assert.equal((await stranger.post('/api/rooms/take-seat', { code: 'ABCDEFGH', seat: 2 })).status, 404);
        assert.equal((await stranger.post('/api/rooms/take-seat', { code: 'nope!', seat: 2 })).status, 400);
        assert.equal((await stranger.post('/api/rooms/take-seat', { code, seat: 'two' })).status, 400);
    });
});
