import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { LIMITS } from '@play/protocol';
import { nextClimbCommand } from '../support/climbBot.js';
import { HttpClient, RealtimeClient, startTestServer } from '../support/httpHarness.js';
import { TEST_HOST_TOKEN, makeDataDir, removeDataDir } from '../support/serviceFixture.js';

// Two simulated players, each a browser-like HTTP client plus a WebSocket, play Climb on a real
// server: the full room lifecycle, a whole match over realtime, and a restart mid-match.

const cleanups = [];
afterEach(async () => {
    while (cleanups.length > 0) {
        await cleanups.pop()();
    }
});

async function startServer(dataDir, options) {
    const server = await startTestServer({ dataDir }, options);
    let isClosed = false;
    const close = async () => {
        if (!isClosed) {
            isClosed = true;
            await server.close();
        }
    };
    cleanups.push(close);
    return { ...server, close };
}

/** A player: identified over HTTP, connected over realtime. */
async function connectPlayer(baseUrl, displayName, hostToken) {
    const http = new HttpClient(baseUrl);
    await http.identify(displayName, hostToken);
    const realtime = await RealtimeClient.connect(baseUrl, http);
    cleanups.push(async () => realtime.close());
    return { http, realtime };
}

/** The lobby: the host creates a Climb room, the guest joins, both subscribe. */
async function setUpRoom(baseUrl) {
    const host = await connectPlayer(baseUrl, 'Host', TEST_HOST_TOKEN);
    const guest = await connectPlayer(baseUrl, 'Guest');

    const created = await host.http.post('/api/rooms', { gameId: 'climb', options: { stockSize: 2 } });
    const { id: roomId, code } = created.body.room;
    await guest.http.post('/api/rooms/join', { code });

    for (const player of [host, guest]) {
        player.realtime.send({ type: 'subscribe', roomId });
        await player.realtime.next((message) => message.type === 'subscribed');
    }
    return { host, guest, roomId };
}

/** The newest `match` message the player has, waiting for one newer than `afterSeq`. */
function nextMatch(player, afterSeq) {
    return player.realtime.next((message) => message.type === 'match' && message.seq > afterSeq);
}

/**
 * Plays bot moves over realtime until the match ends or `maxMoves` were made. Each move waits for
 * both players' match updates. Returns { moves, updates } with the last update of each player.
 */
async function playMoves(players, roomId, latest, maxMoves) {
    let moves = 0;
    while (moves < maxMoves && latest[0].match.outcome === null) {
        const moverIndex = latest.findIndex((update) => nextClimbCommand(update.match) !== null);
        const command = nextClimbCommand(latest[moverIndex].match);

        const result = await players[moverIndex].realtime.request({ type: 'command', roomId, command });
        assert.equal(result.ok, true, JSON.stringify(result.error));
        moves += 1;

        for (const [index, player] of players.entries()) {
            latest[index] = await nextMatch(player, latest[index].seq);
        }
    }
    return moves;
}

describe('a Climb match between two clients', () => {
    it('runs the room lifecycle and plays to the end over realtime', async () => {
        const dataDir = makeDataDir();
        cleanups.push(async () => removeDataDir(dataDir));
        const server = await startServer(dataDir);
        const { host, guest, roomId } = await setUpRoom(server.baseUrl);
        const players = [host, guest];

        const ready = await guest.realtime.request({ type: 'action', roomId, name: 'ready', body: { ready: true } });
        assert.equal(ready.ok, true);
        const started = await host.realtime.request({ type: 'action', roomId, name: 'start' });
        assert.equal(started.body.room.status, 'playing');

        const latest = [await nextMatch(host, 0), await nextMatch(guest, 0)];
        assert.equal(latest[0].match.seat, 1);
        assert.equal(latest[1].match.seat, 2);

        const moves = await playMoves(players, roomId, latest, 200);
        assert.equal(moves, 9);
        assert.deepEqual(latest[0].match.outcome, latest[1].match.outcome);

        const room = await host.realtime.next((message) => message.type === 'room' && message.room.status === 'finished');
        assert.equal(room.room.match.status, 'finished');

        // Back to the lobby to switch games.
        await host.realtime.request({ type: 'action', roomId, name: 'returnToLobby' });
        const switched = await host.realtime.request({ type: 'action', roomId, name: 'setGame', body: { gameId: 'playdeal' } });
        assert.equal(switched.body.room.gameId, 'playdeal');
        assert.equal(switched.body.room.status, 'lobby');
    });

    it('resumes a match after the server restarts', async () => {
        const dataDir = makeDataDir();
        cleanups.push(async () => removeDataDir(dataDir));
        const first = await startServer(dataDir, { epoch: 'first-boot' });
        const { host, guest, roomId } = await setUpRoom(first.baseUrl);

        await guest.realtime.request({ type: 'action', roomId, name: 'ready', body: { ready: true } });
        await host.realtime.request({ type: 'action', roomId, name: 'start' });
        const latest = [await nextMatch(host, 0), await nextMatch(guest, 0)];
        await playMoves([host, guest], roomId, latest, 4);
        // A snapshot carries no events (they belong to the command that caused them).
        const withoutEvents = (update) => ({ ...update.match, events: [] });
        const viewsBefore = latest.map(withoutEvents);
        const lastSeq = latest[0].seq;

        host.realtime.close();
        guest.realtime.close();
        await first.close();

        const second = await startServer(dataDir, { epoch: 'second-boot' });
        const players = [];
        for (const player of [host, guest]) {
            // Same cookies: the HTTP client is reused against the new server's address.
            player.http.baseUrl = second.baseUrl;
            const realtime = await RealtimeClient.connect(second.baseUrl, player.http);
            cleanups.push(async () => realtime.close());
            players.push({ http: player.http, realtime });
        }

        const resumed = [];
        for (const player of players) {
            player.realtime.send({ type: 'subscribe', roomId, epoch: 'first-boot', lastSeq });
            await player.realtime.next((message) => message.type === 'resync');
            resumed.push(await player.realtime.next((message) => message.type === 'match'));
        }

        assert.deepEqual(resumed.map(withoutEvents), viewsBefore);
        const moves = await playMoves(players, roomId, resumed, 200);
        assert.equal(moves, 5);
        assert.notEqual(resumed[0].match.outcome, null);
    });

    it('closes a socket that sends a message over the size cap', async () => {
        const dataDir = makeDataDir();
        cleanups.push(async () => removeDataDir(dataDir));
        const server = await startServer(dataDir);
        const player = await connectPlayer(server.baseUrl, 'Big');

        const closed = new Promise((resolve) => player.realtime.onClose(resolve));
        player.realtime.send({ type: 'ping', padding: 'x'.repeat(LIMITS.MAX_MESSAGE_BYTES) });
        assert.equal(await closed, 1009);
    });

    it('refuses a realtime connection without an identity', async () => {
        const dataDir = makeDataDir();
        cleanups.push(async () => removeDataDir(dataDir));
        const server = await startServer(dataDir);

        await assert.rejects(RealtimeClient.connect(server.baseUrl, new HttpClient(server.baseUrl)), /401/);
    });
});
