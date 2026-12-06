import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../../src/app.js';
import { Database } from '../../src/database/Database.js';
import { createQuietLogger } from './quietLogger.js';

// The whole server built through its container, on an in-memory database, without listening:
// the services, the runner and the channels as the real server wires them. Tests call room
// actions as any caller and check the results and the database.

export const TEST_HOST_TOKEN = 'test-host-token-0123456789';

// Every match in the tests uses this seed, so they play out the same every run. With two players
// and stockSize 2, the Climb bot (climbBot.js) wins in 9 moves. Some seeds deal Climb hands that
// can never be played, since Climb has no discard; this one doesn't.
export const TEST_SEED = 'test-seed-4';

/** A config like loadConfig's, without touching the environment. */
export function testConfig(overrides = {}) {
    return {
        host: '127.0.0.1',
        port: 0,
        dataDir: path.join(os.tmpdir(), 'play-tests-unused'),
        staticDir: path.join(os.tmpdir(), 'play-tests-no-web-client'),
        sessionSecret: 'test-session-secret',
        sessionSecretGenerated: false,
        hostToken: TEST_HOST_TOKEN,
        hostTokenGenerated: false,
        allowGuestRooms: false,
        trustProxy: 'loopback',
        staleRoomMaxIdleMs: 60 * 60 * 1000,
        snapshotEvery: 50,
        publicUrl: null,
        // The tests play Climb, the example game, because its matches are short.
        showExampleGames: true,
        realtimeRateLimit: { limit: 40, windowMs: 10 * 1000 },
        realtimeConnectionLimits: { perPlayer: 5, perAddress: 40 },
        voice: { stunUrls: ['stun:stun.test:3478'], turn: null },
        ...overrides,
    };
}

/** A fresh temporary DATA_DIR; remove it with removeDataDir. */
export function makeDataDir() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'play-server-test-'));
}

export function removeDataDir(dataDir) {
    fs.rmSync(dataDir, { recursive: true, force: true });
}

/**
 * Builds the server on an in-memory database. `configOverrides` change the config; `options`
 * are createServer's. Returns helpers; call close() when done.
 */
export function createServiceFixture(configOverrides = {}, options = {}) {
    const logger = createQuietLogger();
    const clock = { now: new Date('2026-01-01T12:00:00.000Z') };
    const instance = createServer(testConfig(configOverrides), {
        logger,
        database: Database.openInMemory(),
        now: () => clock.now,
        epoch: 'test-epoch',
        newSeed: () => TEST_SEED,
        ...options,
    });
    const get = (name) => instance.container.get(name);

    return {
        instance,
        get,
        logger,
        clock,
        repositories: get('repositories'),

        /** A new guest, as the caller object the runner takes. */
        addGuest(displayName, { isServerHost = false } = {}) {
            const { player } = get('identityService').register(displayName);
            return { playerId: player.id, displayName: player.displayName, isServerHost };
        },

        /** Runs a room action; returns the runner's { status, body }. */
        run(caller, name, roomId = null, body = {}) {
            return get('roomActionRunner').runAction(name, { caller, roomId, body });
        },

        /** Moves the clock on. */
        advance(ms) {
            clock.now = new Date(clock.now.getTime() + ms);
        },

        close: () => instance.close(),
    };
}

/**
 * A fixture with a lobby: the server host creates a room of `gameId`, and `guestCount` guests
 * join it. Returns { fixture, host, guests, roomId, code }.
 */
export function createLobby({ gameId = 'climb', options, guestCount = 1, configOverrides } = {}) {
    const fixture = createServiceFixture(configOverrides);
    const host = fixture.addGuest('Host', { isServerHost: true });
    const created = fixture.run(host, 'create', null, { gameId, options });
    if (created.status !== 200) {
        throw new Error(`create failed: ${JSON.stringify(created.body)}`);
    }

    const { id: roomId, code } = created.body.room;
    const guests = [];
    for (let index = 1; index <= guestCount; index += 1) {
        const guest = fixture.addGuest(`Guest ${index}`);
        fixture.run(guest, 'join', roomId, { code });
        guests.push(guest);
    }
    return { fixture, host, guests, roomId, code };
}

/** Every guest gets ready, then the host starts. Returns the start response. */
export function startMatch({ fixture, host, guests, roomId }) {
    for (const guest of guests) {
        fixture.run(guest, 'ready', roomId, { ready: true });
    }
    return fixture.run(host, 'start', roomId);
}
