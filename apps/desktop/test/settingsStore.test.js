import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createSettingsStore, isValidPort, SETTINGS_FILE } from '../src/main/settingsStore.js';

/** A store in a fresh temp folder, removed when the test ends. */
function createTempStore(t) {
    const appDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'play-launcher-settings-'));
    t.after(() => fs.rmSync(appDataDir, { recursive: true, force: true }));

    const warnings = [];
    const defaultDataDir = path.join(appDataDir, 'data');
    const store = createSettingsStore({
        appDataDir,
        defaultDataDir,
        onWarning: (message) => warnings.push(message),
    });
    return { store, appDataDir, defaultDataDir, warnings, filePath: path.join(appDataDir, SETTINGS_FILE) };
}

test('without a settings file the defaults apply', (t) => {
    const { store, defaultDataDir, warnings } = createTempStore(t);

    assert.deepEqual(store.load(), { preferredPort: 7100, dataDir: defaultDataDir, isDefaultDataDir: true, roomCodeLength: 4, voiceRelay: null });
    assert.deepEqual(warnings, []);
});

test('saved values are read back, and saving one keeps the other', (t) => {
    const { store, appDataDir } = createTempStore(t);
    const customDir = path.join(appDataDir, 'elsewhere');

    store.save({ preferredPort: 8123 });
    const saved = store.save({ dataDir: customDir });

    assert.deepEqual(saved, { preferredPort: 8123, dataDir: customDir, isDefaultDataDir: false, roomCodeLength: 4, voiceRelay: null });
    assert.deepEqual(store.load(), saved);
});

test('a null data folder goes back to the default', (t) => {
    const { store, appDataDir, defaultDataDir } = createTempStore(t);
    store.save({ dataDir: path.join(appDataDir, 'elsewhere') });

    const saved = store.save({ dataDir: null });

    assert.equal(saved.dataDir, defaultDataDir);
    assert.equal(saved.isDefaultDataDir, true);
});

test('bad values are refused and nothing is written', (t) => {
    const { store, filePath } = createTempStore(t);

    assert.throws(() => store.save({ preferredPort: 80 }), TypeError);
    assert.throws(() => store.save({ preferredPort: 70000 }), TypeError);
    assert.throws(() => store.save({ preferredPort: 8000.5 }), TypeError);
    assert.throws(() => store.save({ dataDir: 'relative/path' }), TypeError);
    assert.throws(() => store.save({ roomCodeLength: 3 }), TypeError);
    assert.throws(() => store.save({ roomCodeLength: 9 }), TypeError);
    assert.throws(() => store.save({ roomCodeLength: '6' }), TypeError);
    assert.equal(fs.existsSync(filePath), false);
});

test('the voice relay is saved trimmed, read back and removed with null', (t) => {
    const { store } = createTempStore(t);

    const saved = store.save({ voiceRelay: { urls: ' turn:relay:3478, turns:relay:443 ', username: ' u ', credential: 'p' } });
    assert.deepEqual(saved.voiceRelay, { urls: 'turn:relay:3478, turns:relay:443', username: 'u', credential: 'p' });
    assert.deepEqual(store.load().voiceRelay, saved.voiceRelay);

    assert.equal(store.save({ voiceRelay: null }).voiceRelay, null);
});

test('a bad voice relay is refused, and a broken one in the file means none', (t) => {
    const { store, filePath } = createTempStore(t);

    assert.throws(() => store.save({ voiceRelay: { urls: 'stun:x', username: 'u', credential: 'p' } }), TypeError);
    assert.throws(() => store.save({ voiceRelay: { urls: 'turn:x', username: '', credential: 'p' } }), TypeError);
    assert.throws(() => store.save({ voiceRelay: 'turn:x' }), TypeError);

    fs.writeFileSync(filePath, JSON.stringify({ voiceRelay: { urls: 'turn:x' } }));
    assert.equal(store.load().voiceRelay, null);
});

test('the room code length is saved and read back', (t) => {
    const { store } = createTempStore(t);

    assert.equal(store.save({ roomCodeLength: 6 }).roomCodeLength, 6);
    assert.equal(store.load().roomCodeLength, 6);
});

test('a broken file falls back to the defaults with a warning', (t) => {
    const { store, filePath, warnings } = createTempStore(t);
    fs.writeFileSync(filePath, '{ not json');

    assert.equal(store.load().preferredPort, 7100);
    assert.equal(warnings.length, 1);
});

test('a hand-edited bad value falls back alone', (t) => {
    const { store, filePath, defaultDataDir } = createTempStore(t);
    fs.writeFileSync(filePath, JSON.stringify({ preferredPort: 9001, dataDir: 'not/absolute' }));

    assert.deepEqual(store.load(), { preferredPort: 9001, dataDir: defaultDataDir, isDefaultDataDir: true, roomCodeLength: 4, voiceRelay: null });
});

test('isValidPort takes whole numbers from 1024 to 65535', () => {
    assert.equal(isValidPort(1024), true);
    assert.equal(isValidPort(65535), true);
    assert.equal(isValidPort(1023), false);
    assert.equal(isValidPort('7100'), false);
});
