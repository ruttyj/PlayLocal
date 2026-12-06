import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config/config.js';
import { makeDataDir, removeDataDir } from './support/serviceFixture.js';

let dataDir;
afterEach(() => {
    if (dataDir) {
        removeDataDir(dataDir);
        dataDir = null;
    }
});

describe('loadConfig', () => {
    it('has sensible defaults and saves a generated session secret for the next boot', () => {
        dataDir = makeDataDir();
        const config = loadConfig({ DATA_DIR: dataDir });

        assert.equal(config.host, '127.0.0.1');
        assert.equal(config.port, 7100);
        assert.equal(config.trustProxy, 'loopback');
        assert.equal(config.allowGuestRooms, true);
        assert.equal(config.snapshotEvery, 50);
        assert.equal(config.staleRoomMaxIdleMs, 24 * 60 * 60 * 1000);
        assert.equal(config.publicUrl, null);
        assert.equal(config.showExampleGames, false);
        assert.equal(config.roomCodeLength, 4);
        assert.deepEqual(config.realtimeRateLimit, { limit: 40, windowMs: 10 * 1000 });
        assert.equal(config.sessionSecretGenerated, true);
        assert.equal(fs.readFileSync(path.join(dataDir, 'session-secret'), 'utf8'), config.sessionSecret);
        assert.equal(loadConfig({ DATA_DIR: dataDir }).sessionSecret, config.sessionSecret);
    });

    it('generates a host token per boot unless one is passed', () => {
        dataDir = makeDataDir();
        const generated = loadConfig({ DATA_DIR: dataDir });
        assert.equal(generated.hostTokenGenerated, true);
        assert.notEqual(loadConfig({ DATA_DIR: dataDir }).hostToken, generated.hostToken);

        const passed = loadConfig({ DATA_DIR: dataDir, HOST_TOKEN: 'launcher-token-0123456789' });
        assert.equal(passed.hostToken, 'launcher-token-0123456789');
        assert.equal(passed.hostTokenGenerated, false);
    });

    it('reads the settings and refuses bad values', () => {
        dataDir = makeDataDir();
        const base = { DATA_DIR: dataDir, SESSION_SECRET: 's' };
        const config = loadConfig({ ...base, PORT: '0', ALLOW_GUEST_ROOMS: 'no', STALE_ROOM_HOURS: '0', SNAPSHOT_EVERY: '10' });

        assert.equal(config.port, 0);
        assert.equal(config.allowGuestRooms, false);
        assert.equal(config.staleRoomMaxIdleMs, null);
        assert.equal(config.snapshotEvery, 10);

        assert.equal(loadConfig({ ...base, HOST: '0.0.0.0' }).host, '0.0.0.0');
        assert.equal(loadConfig({ ...base, HOST: '::1' }).host, '::1');
        assert.throws(() => loadConfig({ ...base, HOST: 'my-pc' }), /Invalid HOST/);
        assert.throws(() => loadConfig({ ...base, PORT: 'eighty' }), /Invalid PORT/);
        assert.throws(() => loadConfig({ ...base, ALLOW_GUEST_ROOMS: 'maybe' }), /Invalid ALLOW_GUEST_ROOMS/);
        assert.throws(() => loadConfig({ ...base, HOST_TOKEN: 'short' }), /at least 16/);
        assert.throws(() => loadConfig({ ...base, SNAPSHOT_EVERY: '0' }), /Invalid SNAPSHOT_EVERY/);
    });

    it('reads the room code length and refuses one outside 4 to 8', () => {
        dataDir = makeDataDir();
        const base = { DATA_DIR: dataDir, SESSION_SECRET: 's' };

        assert.equal(loadConfig({ ...base, ROOM_CODE_LENGTH: '6' }).roomCodeLength, 6);
        assert.throws(() => loadConfig({ ...base, ROOM_CODE_LENGTH: '3' }), /Invalid ROOM_CODE_LENGTH/);
        assert.throws(() => loadConfig({ ...base, ROOM_CODE_LENGTH: '9' }), /Invalid ROOM_CODE_LENGTH/);
        assert.throws(() => loadConfig({ ...base, ROOM_CODE_LENGTH: '5.5' }), /Invalid ROOM_CODE_LENGTH/);
    });

    it('reads the public URL as an origin, the example-game flag and the realtime rate limit', () => {
        dataDir = makeDataDir();
        const base = { DATA_DIR: dataDir, SESSION_SECRET: 's' };
        const config = loadConfig({
            ...base,
            PUBLIC_URL: 'https://x.trycloudflare.com/lobby?a=1',
            SHOW_EXAMPLE_GAMES: 'true',
            REALTIME_RATE_LIMIT: '500',
            REALTIME_RATE_WINDOW_SECONDS: '2',
        });

        assert.equal(config.publicUrl, 'https://x.trycloudflare.com');
        assert.equal(config.showExampleGames, true);
        assert.deepEqual(config.realtimeRateLimit, { limit: 500, windowMs: 2000 });

        assert.throws(() => loadConfig({ ...base, PUBLIC_URL: 'ftp://x' }), /Invalid PUBLIC_URL/);
        assert.throws(() => loadConfig({ ...base, REALTIME_RATE_LIMIT: '0' }), /Invalid REALTIME_RATE_LIMIT/);
        assert.throws(() => loadConfig({ ...base, REALTIME_RATE_WINDOW_SECONDS: '1.5' }), /Invalid REALTIME_RATE_WINDOW_SECONDS/);
    });

    it('caps open sockets per player and per address, 5 and 40 unless set', () => {
        dataDir = makeDataDir();
        const base = { DATA_DIR: dataDir, SESSION_SECRET: 's' };

        assert.deepEqual(loadConfig(base).realtimeConnectionLimits, { perPlayer: 5, perAddress: 40 });
        const config = loadConfig({ ...base, REALTIME_MAX_SOCKETS_PER_PLAYER: '2', REALTIME_MAX_SOCKETS_PER_ADDRESS: '9' });
        assert.deepEqual(config.realtimeConnectionLimits, { perPlayer: 2, perAddress: 9 });

        assert.throws(() => loadConfig({ ...base, REALTIME_MAX_SOCKETS_PER_PLAYER: '0' }), /Invalid REALTIME_MAX_SOCKETS_PER_PLAYER/);
        assert.throws(() => loadConfig({ ...base, REALTIME_MAX_SOCKETS_PER_ADDRESS: 'lots' }), /Invalid REALTIME_MAX_SOCKETS_PER_ADDRESS/);
    });

    it('reads voice chat\'s STUN servers and optional TURN relay', () => {
        dataDir = makeDataDir();
        const base = { DATA_DIR: dataDir, SESSION_SECRET: 's' };

        assert.deepEqual(loadConfig(base).voice, { stunUrls: ['stun:stun.cloudflare.com:3478'], turn: null });
        assert.deepEqual(loadConfig({ ...base, VOICE_STUN_URLS: 'none' }).voice.stunUrls, []);
        assert.deepEqual(loadConfig({ ...base, VOICE_STUN_URLS: 'stun:a:3478, stuns:b' }).voice.stunUrls, ['stun:a:3478', 'stuns:b']);

        const withSecret = loadConfig({ ...base, VOICE_TURN_URLS: 'turn:relay:3478,turns:relay:443', VOICE_TURN_SECRET: 'k' });
        assert.deepEqual(withSecret.voice.turn, { urls: ['turn:relay:3478', 'turns:relay:443'], secret: 'k' });
        const withLogin = loadConfig({ ...base, VOICE_TURN_URLS: 'turn:relay', VOICE_TURN_USERNAME: 'u', VOICE_TURN_CREDENTIAL: 'p' });
        assert.deepEqual(withLogin.voice.turn, { urls: ['turn:relay'], username: 'u', credential: 'p' });

        assert.throws(() => loadConfig({ ...base, VOICE_STUN_URLS: 'http://x' }), /Invalid VOICE_STUN_URLS/);
        assert.throws(() => loadConfig({ ...base, VOICE_TURN_URLS: 'stun:x', VOICE_TURN_SECRET: 'k' }), /Invalid VOICE_TURN_URLS/);
        assert.throws(() => loadConfig({ ...base, VOICE_TURN_URLS: 'turn:relay', VOICE_TURN_USERNAME: 'u' }), /needs VOICE_TURN_SECRET/);
        assert.throws(() => loadConfig({ ...base, VOICE_TURN_SECRET: 'k' }), /need VOICE_TURN_URLS/);
    });
});
