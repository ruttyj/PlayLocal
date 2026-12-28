import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { checkExternalUrl, createSenderCheck, registerIpcHandlers } from '../src/main/ipc.js';
import ipcChannels from '../src/shared/ipcChannels.cjs';

const { INVOKE_CHANNELS, EVENT_CHANNELS } = ipcChannels;

const TRUSTED_EVENT = { trusted: true };
const TUNNEL_URL = 'https://brave-otter.trycloudflare.com';
const HOST_SEAT_URL = 'http://localhost:7100/?hostToken=secret-host-token';
const ROOMS = [{
    id: 'r1',
    code: 'ABCDEFGH',
    gameId: 'playdeal',
    status: 'lobby',
    players: 1,
    online: 0,
    members: [{ playerId: 'p1', displayName: 'Mia', online: false }],
    matchStatus: null,
}];
const RESUME_LINK = { url: `${TUNNEL_URL}/r/ABCDEFGH?resume=p1.secret`, tunnelUrl: TUNNEL_URL, lifetimeMs: 1000 };

// --- Fakes ---

/** Stands in for ipcMain: keeps the handlers so tests can invoke them like a renderer would. */
function fakeIpcMain() {
    const handlers = new Map();
    return {
        handlers,
        handle(channel, handler) {
            if (handlers.has(channel)) {
                throw new Error(`Second handler for ${channel}`);
            }
            handlers.set(channel, handler);
        },
        removeHandler(channel) {
            handlers.delete(channel);
        },
    };
}

function snapshot(overrides = {}) {
    return {
        status: 'idle',
        port: null,
        url: null,
        previousUrl: null,
        error: null,
        retry: null,
        serverLog: [],
        tunnelLog: [],
        ...overrides,
    };
}

/** A hosting session whose state the test sets; it records the calls it gets. */
class FakeSession extends EventEmitter {
    calls = [];
    state = snapshot();
    hostSeatUrl = null;
    resumeLink = RESUME_LINK;
    resumeLinksFor = [];

    getState() {
        return this.state;
    }

    async createResumeLink(player) {
        this.resumeLinksFor.push(player);
        if (this.resumeLink instanceof Error) {
            throw this.resumeLink;
        }
        return this.resumeLink;
    }

    getHostSeatUrl() {
        return this.hostSeatUrl;
    }

    async start() {
        this.calls.push('start');
        return this.state;
    }

    async retry() {
        this.calls.push('retry');
        return this.state;
    }

    async stop() {
        this.calls.push('stop');
        this.state = snapshot();
    }

    /** Changes the state and emits it, as the real session does. */
    publish(overrides) {
        this.state = snapshot(overrides);
        this.emit('state', this.state);
    }
}

function fakeSettingsStore() {
    const store = {
        stored: { preferredPort: 7100, dataDir: null },
        saves: [],
        load() {
            return {
                preferredPort: store.stored.preferredPort,
                dataDir: store.stored.dataDir ?? '/user-data/data',
                isDefaultDataDir: store.stored.dataDir === null,
            };
        },
        save(changes) {
            store.saves.push(changes);
            store.stored = { ...store.stored, ...changes };
            return store.load();
        },
    };
    return store;
}

function fakeKeepAwake() {
    const listeners = new Set();
    return {
        onBattery: false,
        listeners,
        isOnBattery() {
            return this.onBattery;
        },
        onBatteryChange(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        emitChange(onBattery) {
            this.onBattery = onBattery;
            for (const listener of listeners) {
                listener(onBattery);
            }
        },
    };
}

/** The in-app updater (appUpdater.js): the test pushes statuses with emitStatus. */
function fakeAppUpdater() {
    const listeners = new Set();
    return {
        calls: [],
        listeners,
        status: { canInstall: true, unsupportedReason: null, phase: 'idle', percent: null, error: null },
        getStatus() {
            return this.status;
        },
        async download() {
            this.calls.push('download');
            return { ok: true };
        },
        install() {
            this.calls.push('install');
            return { ok: true };
        },
        onStatus(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        emitStatus(status) {
            this.status = status;
            for (const listener of listeners) {
                listener(status);
            }
        },
    };
}

/** Builds every dependency as a fake, registers the handlers and returns the lot. */
function setup() {
    const deps = {
        ipcMain: fakeIpcMain(),
        session: new FakeSession(),
        settingsStore: fakeSettingsStore(),
        keepAwake: fakeKeepAwake(),
        appUpdater: fakeAppUpdater(),
        sent: [],
        opened: [],
        openedFolders: [],
        openFolderError: '',
        chosenFolder: null,
    };
    const unregister = registerIpcHandlers({
        ipcMain: deps.ipcMain,
        session: deps.session,
        settingsStore: deps.settingsStore,
        keepAwake: deps.keepAwake,
        appUpdater: deps.appUpdater,
        appVersion: '1.2.3',
        openExternal: async (url) => {
            deps.opened.push(url);
        },
        openFolder: async (folderPath) => {
            deps.openedFolders.push(folderPath);
            return deps.openFolderError;
        },
        chooseFolder: async () => deps.chosenFolder,
        send: (channel, payload) => deps.sent.push({ channel, payload }),
        isTrustedSender: (event) => event.trusted === true,
    });

    function invoke(name, ...args) {
        const handler = deps.ipcMain.handlers.get(INVOKE_CHANNELS[name]);
        return handler(TRUSTED_EVENT, ...args);
    }

    // The same object the fakes read, so a test can change chosenFolder or openFolderError.
    return Object.assign(deps, { unregister, invoke });
}

// --- Registration ---

test('registers one handler per invoke channel', () => {
    const { ipcMain } = setup();

    assert.deepEqual([...ipcMain.handlers.keys()].sort(), Object.values(INVOKE_CHANNELS).sort());
});

test('unregister removes the handlers and stops forwarding events', () => {
    const { ipcMain, session, keepAwake, appUpdater, sent, unregister } = setup();

    unregister();
    session.publish({ status: 'hosting' });
    session.emit('url-changed', { previousUrl: 'a', url: 'b' });
    session.emit('rooms', ROOMS);
    keepAwake.emitChange(true);
    appUpdater.emitStatus({ ...appUpdater.status, phase: 'downloading', percent: 5 });

    assert.equal(ipcMain.handlers.size, 0);
    assert.deepEqual(sent, []);
    assert.equal(keepAwake.listeners.size, 0);
    assert.equal(appUpdater.listeners.size, 0);
});

test('every handler rejects a sender that is not the launcher window', async () => {
    const { ipcMain, session, opened } = setup();
    session.hostSeatUrl = HOST_SEAT_URL;

    for (const handler of ipcMain.handlers.values()) {
        await assert.rejects(async () => handler({ trusted: false }), /Untrusted IPC sender/);
    }
    assert.deepEqual(session.calls, []);
    assert.deepEqual(opened, []);
});

// --- Hosting ---

test('start, retry and getState return the session snapshot', async () => {
    const { session, invoke } = setup();
    session.state = snapshot({ status: 'hosting', url: TUNNEL_URL });

    assert.deepEqual(await invoke('start'), session.state);
    assert.deepEqual(await invoke('retry'), session.state);
    assert.deepEqual(await invoke('getState'), session.state);
    assert.deepEqual(session.calls, ['start', 'retry']);
});

test('stop stops the session and returns the snapshot after it', async () => {
    const { session, invoke } = setup();
    session.state = snapshot({ status: 'hosting' });

    const result = await invoke('stop');

    assert.deepEqual(session.calls, ['stop']);
    assert.equal(result.status, 'idle');
});

test('state and url-changed events are pushed to the renderer', () => {
    const { session, sent } = setup();

    session.publish({ status: 'hosting', url: TUNNEL_URL });
    session.emit('url-changed', { previousUrl: TUNNEL_URL, url: 'https://new.trycloudflare.com' });

    assert.deepEqual(sent, [
        { channel: EVENT_CHANNELS.state, payload: session.state },
        { channel: EVENT_CHANNELS.urlChanged, payload: { previousUrl: TUNNEL_URL, url: 'https://new.trycloudflare.com' } },
    ]);
});

// --- Rooms ---

test('rooms are pushed to the renderer and answered from the cache', async () => {
    const { session, sent, invoke } = setup();
    assert.equal(await invoke('getRooms'), null);

    session.emit('rooms', ROOMS);

    assert.deepEqual(sent, [{ channel: EVENT_CHANNELS.rooms, payload: ROOMS }]);
    assert.deepEqual(await invoke('getRooms'), ROOMS);
});

test('a null after a stop clears the cache', async () => {
    const { session, invoke } = setup();
    session.emit('rooms', ROOMS);

    session.emit('rooms', null);

    assert.equal(await invoke('getRooms'), null);
});

// --- Host seat ---

test('openHostSeat opens the session\'s host seat link', async () => {
    const { session, opened, invoke } = setup();
    session.hostSeatUrl = HOST_SEAT_URL;

    assert.deepEqual(await invoke('openHostSeat'), { ok: true });
    assert.deepEqual(opened, [HOST_SEAT_URL]);
});

test('openHostSeat refuses before the server is up, and ignores any argument', async () => {
    const { opened, invoke } = setup();

    const result = await invoke('openHostSeat', 'https://evil.example.com');

    assert.equal(result.ok, false);
    assert.deepEqual(opened, []);
});

// --- Way-back links ---

test('createResumeLink makes a link for a player in the rooms list, with the room\'s own code', async () => {
    const { session, invoke } = setup();
    session.emit('rooms', ROOMS);

    const result = await invoke('createResumeLink', { roomId: 'r1', playerId: 'p1', roomCode: 'FORGED' });

    assert.deepEqual(result, { ok: true, ...RESUME_LINK });
    assert.deepEqual(session.resumeLinksFor, [{ playerId: 'p1', roomCode: 'ABCDEFGH' }]);
});

test('createResumeLink refuses anyone the rooms list doesn\'t show in that room', async () => {
    const { session, invoke } = setup();
    assert.equal((await invoke('createResumeLink', { roomId: 'r1', playerId: 'p1' })).ok, false);

    session.emit('rooms', ROOMS);
    assert.equal((await invoke('createResumeLink', { roomId: 'r1', playerId: 'p2' })).ok, false);
    assert.equal((await invoke('createResumeLink', { roomId: 'r2', playerId: 'p1' })).ok, false);
    assert.deepEqual(session.resumeLinksFor, []);
});

test('createResumeLink answers with why the link couldn\'t be made', async () => {
    const { session, invoke } = setup();
    session.emit('rooms', ROOMS);

    session.resumeLink = new Error('POST /api/host/resume-code answered 404');
    const refused = await invoke('createResumeLink', { roomId: 'r1', playerId: 'p1' });
    assert.equal(refused.ok, false);
    assert.match(refused.error, /answered 404/);

    session.resumeLink = null;
    assert.equal((await invoke('createResumeLink', { roomId: 'r1', playerId: 'p1' })).ok, false);
});

test('createResumeLink rejects a malformed player', async () => {
    const { session, invoke } = setup();
    session.emit('rooms', ROOMS);

    for (const player of [undefined, null, 'p1', [], {}, { roomId: 'r1' }, { roomId: 'r1', playerId: 7 }]) {
        await assert.rejects(invoke('createResumeLink', player), TypeError);
    }
    assert.deepEqual(session.resumeLinksFor, []);
});

// --- Opening links ---

test('openExternal opens links on the current tunnel', async () => {
    const { session, opened, invoke } = setup();
    session.state = snapshot({ status: 'hosting', url: TUNNEL_URL });

    await invoke('openExternal', `${TUNNEL_URL}/room/ABCD`);

    assert.deepEqual(opened, [`${TUNNEL_URL}/room/ABCD`]);
});

test('openExternal rejects anything but an https link on the current tunnel', async () => {
    const { session, opened, invoke } = setup();
    session.state = snapshot({ status: 'hosting', url: TUNNEL_URL });
    const refused = [
        undefined,
        42,
        'not a url',
        'http://brave-otter.trycloudflare.com',
        'https://other.trycloudflare.com',
        'https://brave-otter.trycloudflare.com.evil.example',
        'file:///C:/Windows/System32/calc.exe',
        'javascript:alert(1)',
        HOST_SEAT_URL,
        `${TUNNEL_URL}/${'x'.repeat(3000)}`,
    ];

    for (const url of refused) {
        await assert.rejects(() => invoke('openExternal', url), TypeError, String(url).slice(0, 60));
    }
    assert.deepEqual(opened, []);
});

test('checkExternalUrl refuses every link while there is no tunnel', () => {
    assert.throws(() => checkExternalUrl(TUNNEL_URL, null), TypeError);
});

// --- Settings ---

test('getSettings returns the stored settings', async () => {
    const { invoke } = setup();

    assert.deepEqual(await invoke('getSettings'), { preferredPort: 7100, dataDir: '/user-data/data', isDefaultDataDir: true });
});

test('saveSettings saves the preferred port and returns the result', async () => {
    const { settingsStore, invoke } = setup();

    const result = await invoke('saveSettings', { preferredPort: 8123 });

    assert.deepEqual(settingsStore.saves, [{ preferredPort: 8123 }]);
    assert.equal(result.preferredPort, 8123);
});

test('saveSettings saves the room code length', async () => {
    const { settingsStore, invoke } = setup();

    await invoke('saveSettings', { roomCodeLength: 6 });

    assert.deepEqual(settingsStore.saves, [{ roomCodeLength: 6 }]);
});

test('saveSettings saves the voice relay, or null to remove it', async () => {
    const { settingsStore, invoke } = setup();

    await invoke('saveSettings', { voiceRelay: { urls: 'turn:relay', username: 'u', credential: 'p' } });
    await invoke('saveSettings', { voiceRelay: null });

    assert.deepEqual(settingsStore.saves, [{ voiceRelay: { urls: 'turn:relay', username: 'u', credential: 'p' } }, { voiceRelay: null }]);
});

test('saveSettings rejects payloads that are not a settings object with a usable port', async () => {
    const { settingsStore, invoke } = setup();
    const refused = [
        null,
        'preferredPort=80',
        [],
        { preferredPort: 80 },
        { preferredPort: 70000 },
        { preferredPort: '8000' },
        { roomCodeLength: 3 },
        { roomCodeLength: 9 },
        { roomCodeLength: '6' },
        { voiceRelay: { urls: 'http://x', username: 'u', credential: 'p' } },
        { voiceRelay: { urls: 'turn:x' } },
        { dataDir: '/elsewhere' },
        { somethingElse: 1 },
    ];

    for (const changes of refused) {
        await assert.rejects(() => invoke('saveSettings', changes), TypeError, JSON.stringify(changes));
    }
    assert.deepEqual(settingsStore.saves, []);
});

test('chooseDataDir saves the folder picked in the system dialog', async () => {
    const harness = setup();
    harness.chosenFolder = '/picked/folder';

    const result = await harness.invoke('chooseDataDir', '/ignored/renderer/path');

    assert.deepEqual(harness.settingsStore.saves, [{ dataDir: '/picked/folder' }]);
    assert.equal(result.dataDir, '/picked/folder');
});

test('chooseDataDir changes nothing when the dialog is cancelled', async () => {
    const { settingsStore, invoke } = setup();

    const result = await invoke('chooseDataDir');

    assert.deepEqual(settingsStore.saves, []);
    assert.equal(result.isDefaultDataDir, true);
});

test('resetDataDir goes back to the default folder', async () => {
    const { settingsStore, invoke } = setup();

    await invoke('resetDataDir');

    assert.deepEqual(settingsStore.saves, [{ dataDir: null }]);
});

test('openDataDir opens the current data folder, and reports a failure', async () => {
    const harness = setup();

    assert.deepEqual(await harness.invoke('openDataDir'), { ok: true });
    harness.openFolderError = 'Access denied';
    const failed = await harness.invoke('openDataDir');

    assert.deepEqual(harness.openedFolders, ['/user-data/data', '/user-data/data']);
    assert.equal(failed.ok, false);
    assert.match(failed.error, /Access denied/);
});

// --- Updates, power and app info ---

test('update requests go to the in-app updater, and its statuses are pushed', async () => {
    const { appUpdater, sent, invoke } = setup();

    assert.deepEqual(await invoke('getUpdateStatus'), appUpdater.status);
    await invoke('downloadUpdate');
    await invoke('installUpdate');
    const next = { ...appUpdater.status, phase: 'ready', percent: 100 };
    appUpdater.emitStatus(next);

    assert.deepEqual(appUpdater.calls, ['download', 'install']);
    assert.deepEqual(sent, [{ channel: EVENT_CHANNELS.updateStatus, payload: next }]);
});

test('getPowerStatus reports battery power, and changes are pushed', async () => {
    const { keepAwake, sent, invoke } = setup();

    assert.deepEqual(await invoke('getPowerStatus'), { onBattery: false });
    keepAwake.emitChange(true);

    assert.deepEqual(sent, [{ channel: EVENT_CHANNELS.powerStatus, payload: { onBattery: true } }]);
});

test('getAppInfo returns the app version', async () => {
    const { invoke } = setup();

    assert.deepEqual(await invoke('getAppInfo'), { version: '1.2.3' });
});

// --- Sender check ---

const RENDERER_FILE_URL = 'file:///C:/Apps/Play/dist-renderer/index.html';

/** An IPC event from `frameUrl`, in the main frame of `webContents` unless `subFrame` is set. */
function ipcEvent(webContents, frameUrl, { subFrame = false } = {}) {
    const mainFrame = { url: frameUrl };
    webContents.mainFrame = mainFrame;
    let senderFrame = mainFrame;
    if (subFrame) {
        senderFrame = { url: frameUrl };
    }
    return { sender: webContents, senderFrame };
}

test('the sender check accepts the launcher page in the launcher window', () => {
    const webContents = {};
    const isTrusted = createSenderCheck({ getWebContents: () => webContents, rendererFileUrl: RENDERER_FILE_URL });

    assert.equal(isTrusted(ipcEvent(webContents, RENDERER_FILE_URL)), true);
    assert.equal(isTrusted(ipcEvent(webContents, `${RENDERER_FILE_URL}#/settings`)), true);
});

test('the sender check rejects other windows, sub-frames and other pages', () => {
    const webContents = {};
    const isTrusted = createSenderCheck({ getWebContents: () => webContents, rendererFileUrl: RENDERER_FILE_URL });

    assert.equal(isTrusted(ipcEvent({}, RENDERER_FILE_URL)), false, 'another window');
    assert.equal(isTrusted(ipcEvent(webContents, RENDERER_FILE_URL, { subFrame: true })), false, 'a sub-frame');
    assert.equal(isTrusted(ipcEvent(webContents, 'file:///C:/Apps/Play/dist-renderer/other.html')), false);
    assert.equal(isTrusted(ipcEvent(webContents, 'https://evil.example.com/')), false);
    assert.equal(isTrusted(ipcEvent(webContents, 'data:text/html,hi')), false);
    assert.equal(isTrusted(ipcEvent(webContents, 'not a url')), false);
    assert.equal(isTrusted({ sender: webContents, senderFrame: null }), false, 'a destroyed frame');
});

test('the sender check rejects everything once the window is gone', () => {
    const webContents = {};
    const isTrusted = createSenderCheck({ getWebContents: () => null, rendererFileUrl: RENDERER_FILE_URL });

    assert.equal(isTrusted(ipcEvent(webContents, RENDERER_FILE_URL)), false);
});

test('with a renderer dev server the sender check accepts only its origin', () => {
    const webContents = {};
    const isTrusted = createSenderCheck({
        getWebContents: () => webContents,
        rendererFileUrl: RENDERER_FILE_URL,
        rendererDevUrl: 'http://localhost:5174',
    });

    assert.equal(isTrusted(ipcEvent(webContents, 'http://localhost:5174/')), true);
    assert.equal(isTrusted(ipcEvent(webContents, 'http://localhost:5174/settings?x=1')), true);
    assert.equal(isTrusted(ipcEvent(webContents, 'http://localhost:5175/')), false);
    assert.equal(isTrusted(ipcEvent(webContents, RENDERER_FILE_URL)), false);
});
