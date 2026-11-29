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

        assert.equal(config.port, 7100);
        assert.equal(config.allowGuestRooms, false);
        assert.equal(config.snapshotEvery, 50);
        assert.equal(config.staleRoomMaxIdleMs, 24 * 60 * 60 * 1000);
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
        const config = loadConfig({ ...base, PORT: '0', ALLOW_GUEST_ROOMS: 'yes', STALE_ROOM_HOURS: '0', SNAPSHOT_EVERY: '10' });

        assert.equal(config.port, 0);
        assert.equal(config.allowGuestRooms, true);
        assert.equal(config.staleRoomMaxIdleMs, null);
        assert.equal(config.snapshotEvery, 10);

        assert.throws(() => loadConfig({ ...base, PORT: 'eighty' }), /Invalid PORT/);
        assert.throws(() => loadConfig({ ...base, ALLOW_GUEST_ROOMS: 'maybe' }), /Invalid ALLOW_GUEST_ROOMS/);
        assert.throws(() => loadConfig({ ...base, HOST_TOKEN: 'short' }), /at least 16/);
        assert.throws(() => loadConfig({ ...base, SNAPSHOT_EVERY: '0' }), /Invalid SNAPSHOT_EVERY/);
    });
});
