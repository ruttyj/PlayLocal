import assert from 'node:assert/strict';
import { HttpClient, RealtimeClient, startTestServer } from './httpHarness.js';
import { TEST_HOST_TOKEN, makeDataDir, removeDataDir } from './serviceFixture.js';

// Plays a whole match of any game on a real server, the way browsers would: each player is an
// HTTP client plus a WebSocket, and a bot picks every move from the MatchUpdate the server sent
// that player's seat. Nothing reads the server's state, so a match that finishes shows the
// views carry enough for a client to play.
//
// Each function takes `cleanups`, an array the test empties (calling each, last first) after
// every test.

// --- Server and players -------------------------------------------------

/** A real server on a fresh temporary DATA_DIR. Returns startTestServer's result. */
export async function startServerForTest(cleanups) {
    const dataDir = makeDataDir();
    cleanups.push(async () => removeDataDir(dataDir));

    const server = await startTestServer({ dataDir });
    cleanups.push(() => server.close());
    return server;
}

/** A player: identified over HTTP, connected over realtime. */
async function connectPlayer(cleanups, baseUrl, displayName, hostToken) {
    const http = new HttpClient(baseUrl);
    await http.identify(displayName, hostToken);
    const realtime = await RealtimeClient.connect(baseUrl, http);
    cleanups.push(async () => realtime.close());
    return { http, realtime };
}

/**
 * The host creates a room of `gameId` with `options`, `playerCount - 1` guests join, and all of
 * them subscribe. Returns { players, roomId }, the host first.
 */
async function setUpRoom(cleanups, baseUrl, { gameId, options, playerCount }) {
    const host = await connectPlayer(cleanups, baseUrl, 'Host', TEST_HOST_TOKEN);
    const created = await host.http.post('/api/rooms', { gameId, options });
    assert.equal(created.status, 200, JSON.stringify(created.body));
    const { id: roomId, code } = created.body.room;

    const players = [host];
    for (let index = 1; index < playerCount; index += 1) {
        const guest = await connectPlayer(cleanups, baseUrl, `Guest ${index}`);
        await guest.http.post('/api/rooms/join', { code });
        players.push(guest);
    }

    for (const player of players) {
        player.realtime.send({ type: 'subscribe', roomId });
        await player.realtime.next((message) => message.type === 'subscribed');
    }
    return { players, roomId };
}

/** The player's next `match` message newer than `afterSeq`. */
function nextMatch(player, afterSeq) {
    return player.realtime.next((message) => message.type === 'match' && message.seq > afterSeq);
}

/** Every guest gets ready and the host starts. Returns each player's first match message. */
async function startMatch(players, roomId) {
    const [host, ...guests] = players;
    for (const guest of guests) {
        const ready = await guest.realtime.request({ type: 'action', roomId, name: 'ready', body: { ready: true } });
        assert.equal(ready.ok, true, JSON.stringify(ready.error));
    }
    const started = await host.realtime.request({ type: 'action', roomId, name: 'start' });
    assert.equal(started.body.room.status, 'playing');

    const latest = [];
    for (const player of players) {
        latest.push(await nextMatch(player, 0));
    }
    return latest;
}

// --- Playing ------------------------------------------------------------

/**
 * The seat index whose bot has a move, and the move. Exactly one seat may have one: these
 * games never let two players act at once.
 */
function findMover(latest, chooseCommand) {
    const movers = [];
    for (const [index, update] of latest.entries()) {
        const command = chooseCommand(update.match);
        if (command !== null) {
            movers.push({ index, command });
        }
    }
    assert.equal(movers.length, 1, `expected one seat able to move, found ${movers.length}`);
    return movers[0];
}

/**
 * Sends bot moves until the match has an outcome, failing after `maxMoves`. Each move waits for
 * every player's match update, so `latest` always holds the newest one per player.
 * Returns how many moves were sent.
 *
 * Moves go over HTTP (the command room action) while the views arrive over realtime: a socket
 * may send only 40 messages in 10 seconds, which a bot playing a long game at full speed passes.
 */
async function playToTheEnd(players, roomId, latest, { chooseCommand, maxMoves }) {
    let moves = 0;
    while (latest[0].match.outcome === null) {
        assert.ok(moves < maxMoves, `the match didn't end within ${maxMoves} moves`);

        const { index, command } = findMover(latest, chooseCommand);
        const result = await players[index].http.post(`/api/rooms/${roomId}/actions/command`, { command });
        assert.equal(result.status, 200, `${JSON.stringify(command)} refused: ${JSON.stringify(result.body)}`);
        moves += 1;

        for (const [playerIndex, player] of players.entries()) {
            latest[playerIndex] = await nextMatch(player, latest[playerIndex].seq);
        }
    }
    return moves;
}

/**
 * Creates a room of `gameId`, starts it with `playerCount` players and lets `chooseCommand`
 * (a MatchUpdate -> command or null) play every seat to the end.
 * Returns { moves, latest, players, roomId }: latest holds each player's final MatchUpdate
 * message, in seat order.
 */
export async function playWholeMatch(cleanups, baseUrl, { gameId, options = {}, playerCount, chooseCommand, maxMoves }) {
    const { players, roomId } = await setUpRoom(cleanups, baseUrl, { gameId, options, playerCount });
    const latest = await startMatch(players, roomId);
    for (const [index, update] of latest.entries()) {
        assert.equal(update.match.seat, index + 1);
    }

    const moves = await playToTheEnd(players, roomId, latest, { chooseCommand, maxMoves });
    return { moves, latest, players, roomId };
}

/** Waits until the room reports its match finished, as the host sees it. Returns the room. */
export async function finishedRoom(players) {
    const message = await players[0].realtime.next((entry) => {
        return entry.type === 'room' && entry.room.status === 'finished';
    });
    return message.room;
}
