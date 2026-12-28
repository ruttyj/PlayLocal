// The main-process side of the launcher's IPC bridge (window.launcher, see src/preload/preload.cjs).
// The renderer is treated as untrusted: every request must come from the launcher window and
// every payload is checked here before it reaches the session, the settings file or the
// operating system.
//
// Error convention: a malformed payload rejects (a TypeError), because only a bug or a hostile
// page sends one. A request that is fine but not possible right now (opening the host's seat
// before the server is up) resolves `{ ok: false, error }` for the UI to show.
import ipcChannels from '../shared/ipcChannels.cjs';
import {
    checkVoiceRelay,
    isValidPort,
    isValidRoomCodeLength,
    MAX_PORT,
    MAX_ROOM_CODE_LENGTH,
    MIN_PORT,
    MIN_ROOM_CODE_LENGTH,
} from './settingsStore.js';

const { INVOKE_CHANNELS, EVENT_CHANNELS } = ipcChannels;

const MAX_URL_LENGTH = 2048;
const SETTING_KEYS = new Set(['preferredPort', 'roomCodeLength', 'voiceRelay']);

/**
 * @typedef {object} IpcDependencies
 * @property {{ handle(channel: string, handler: (event: any, ...args: any[]) => unknown): void,
 *   removeHandler(channel: string): void }} ipcMain
 * @property {{ start(): Promise<any>, stop(): Promise<void>, retry(): Promise<any>, getState(): any,
 *   getHostSeatUrl(): string | null,
 *   createResumeLink(player: { playerId: string, roomCode: string }):
 *     Promise<{ url: string, tunnelUrl: string | null, lifetimeMs: number } | null>,
 *   on(event: string, listener: (...args: any[]) => void): unknown,
 *   removeListener(event: string, listener: (...args: any[]) => void): unknown }} session
 * @property {{ load(): any, save(changes: object): any }} settingsStore  settingsStore.js
 * @property {{ isOnBattery(): boolean,
 *   onBatteryChange(listener: (onBattery: boolean) => void): () => void }} keepAwake
 * @property {{ getStatus(): object, download(): Promise<object>, install(): object,
 *   onStatus(listener: (status: object) => void): () => void }} appUpdater  appUpdater.js
 * @property {string} appVersion
 * @property {(url: string) => Promise<void>} openExternal  shell.openExternal
 * @property {(folderPath: string) => Promise<string>} openFolder  makes the folder if needed and
 *   opens it; resolves '' on success, otherwise the error
 * @property {() => Promise<string | null>} chooseFolder  the system folder picker; null when
 *   cancelled
 * @property {(channel: string, payload: unknown) => void} send  pushes to the launcher window
 * @property {(event: any) => boolean} isTrustedSender  true only for the launcher window's page
 */

// --- Payload checks ------------------------------------------------------------------------

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainObject(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Accepts only known settings with values the launcher may use: a port, a room code length and
 * the voice relay (or null to remove it).
 * @param {unknown} changes
 * @returns {{ preferredPort?: number, roomCodeLength?: number, voiceRelay?: object | null }}
 */
function checkSettingsChanges(changes) {
    if (!isPlainObject(changes)) {
        throw new TypeError('Settings changes must be an object');
    }
    for (const key of Object.keys(changes)) {
        if (!SETTING_KEYS.has(key)) {
            throw new TypeError(`Unknown setting: ${key}`);
        }
    }

    /** @type {{ preferredPort?: number, roomCodeLength?: number, voiceRelay?: object | null }} */
    const checked = {};
    if ('preferredPort' in changes) {
        if (!isValidPort(changes.preferredPort)) {
            throw new TypeError(`preferredPort must be a whole number from ${MIN_PORT} to ${MAX_PORT}`);
        }
        checked.preferredPort = changes.preferredPort;
    }
    if ('roomCodeLength' in changes) {
        if (!isValidRoomCodeLength(changes.roomCodeLength)) {
            throw new TypeError(`roomCodeLength must be a whole number from ${MIN_ROOM_CODE_LENGTH} to ${MAX_ROOM_CODE_LENGTH}`);
        }
        checked.roomCodeLength = changes.roomCodeLength;
    }
    if ('voiceRelay' in changes) {
        checked.voiceRelay = checkVoiceRelay(changes.voiceRelay);
    }
    return checked;
}

/**
 * Accepts only the ids of a room and a player in it; whether they exist is for the caller to check.
 * @param {unknown} player
 * @returns {{ roomId: string, playerId: string }}
 */
function checkRoomPlayer(player) {
    if (!isPlainObject(player) || typeof player.roomId !== 'string' || typeof player.playerId !== 'string') {
        throw new TypeError('A player is an object with a roomId and a playerId');
    }
    return { roomId: player.roomId, playerId: player.playerId };
}

/**
 * The host of the live tunnel URL, or null while there is none.
 * @param {string | null} tunnelUrl
 * @returns {string | null}
 */
function hostOf(tunnelUrl) {
    if (tunnelUrl === null) {
        return null;
    }
    return new URL(tunnelUrl).hostname;
}

/**
 * Only https links on the current tunnel leave the app through openExternal. That keeps file:,
 * javascript:, custom protocol handlers and arbitrary sites out of the renderer's reach. The
 * host's own seat is opened by openHostSeat instead, which builds its URL here in main.
 * @param {unknown} url
 * @param {string | null} tunnelUrl  the session's live tunnel URL
 * @returns {string}
 */
export function checkExternalUrl(url, tunnelUrl) {
    if (typeof url !== 'string' || url.length > MAX_URL_LENGTH) {
        throw new TypeError(`url must be a string of at most ${MAX_URL_LENGTH} characters`);
    }

    let parsed;
    try {
        parsed = new URL(url);
    } catch {
        throw new TypeError('url is not a valid URL');
    }
    if (parsed.protocol !== 'https:') {
        throw new TypeError('Only https links can be opened');
    }

    const tunnelHost = hostOf(tunnelUrl);
    if (tunnelHost === null || parsed.hostname !== tunnelHost) {
        throw new TypeError(`Links to ${parsed.hostname} can't be opened`);
    }
    return parsed.href;
}

// --- Sender check --------------------------------------------------------------------------

/**
 * True when `frameUrl` is the launcher page: the dev server's origin when running with one,
 * otherwise the built index.html (any #route on it is fine).
 * @param {string} frameUrl
 * @param {{ rendererFileUrl: string, rendererDevUrl?: string }} page
 */
function isLauncherPage(frameUrl, page) {
    let parsed;
    try {
        parsed = new URL(frameUrl);
    } catch {
        return false;
    }

    if (page.rendererDevUrl) {
        return parsed.origin === new URL(page.rendererDevUrl).origin;
    }
    parsed.hash = '';
    parsed.search = '';
    return parsed.href === page.rendererFileUrl;
}

/**
 * Builds the isTrustedSender check: true only for requests from the launcher window's top
 * frame while it shows the launcher page.
 * @param {object} input
 * @param {() => unknown} input.getWebContents  the launcher window's webContents, or null once closed
 * @param {string} input.rendererFileUrl  file:// URL of the built index.html
 * @param {string} [input.rendererDevUrl]  the renderer's Vite dev server, when running with one
 * @returns {(event: any) => boolean}
 */
export function createSenderCheck({ getWebContents, rendererFileUrl, rendererDevUrl }) {
    return (event) => {
        const webContents = getWebContents();
        const isLauncherWindow = webContents !== null && event.sender === webContents;
        // senderFrame is null once the frame has navigated away or been destroyed.
        const frame = event.senderFrame;
        const isTopFrame = frame !== null && frame !== undefined && frame === event.sender.mainFrame;

        return isLauncherWindow
            && isTopFrame
            && isLauncherPage(frame.url, { rendererFileUrl, rendererDevUrl });
    };
}

// --- Handlers ------------------------------------------------------------------------------

/**
 * The latest room list, kept here so a page that reloads gets it straight away.
 * @typedef {{ latest: import('./roomWatcher.js').RoomSummary[] | null }} RoomsCache
 */

/**
 * The request handlers by channel name, each taking the renderer's (already untrusted)
 * arguments.
 * @param {IpcDependencies} deps
 * @param {RoomsCache} rooms
 * @returns {Record<string, (...args: unknown[]) => unknown>}
 */
function createHandlers(deps, rooms) {
    const { session, settingsStore, keepAwake } = deps;

    async function stop() {
        await session.stop();
        return session.getState();
    }

    async function openHostSeat() {
        const url = session.getHostSeatUrl();
        if (url === null) {
            return { ok: false, error: 'Start hosting first: your seat opens once the server is up.' };
        }

        await deps.openExternal(url);
        return { ok: true };
    }

    /**
     * A one-time link that brings a player back to their room. Only for a player the Rooms panel
     * shows, so the page can't ask for anyone else on the server.
     * @param {unknown} player
     */
    async function createResumeLink(player) {
        const { roomId, playerId } = checkRoomPlayer(player);
        const room = rooms.latest?.find((candidate) => candidate.id === roomId);
        if (!room?.members.some((member) => member.playerId === playerId)) {
            return { ok: false, error: 'That player is no longer in the room.' };
        }

        let link;
        try {
            link = await session.createResumeLink({ playerId, roomCode: room.code });
        } catch (error) {
            return { ok: false, error: `Couldn't make the link: ${/** @type {Error} */ (error).message}` };
        }
        if (link === null) {
            return { ok: false, error: 'Start hosting first: the server makes the link.' };
        }
        return { ok: true, ...link };
    }

    async function chooseDataDir() {
        const folder = await deps.chooseFolder();
        if (folder === null) {
            return settingsStore.load();
        }
        return settingsStore.save({ dataDir: folder });
    }

    async function openDataDir() {
        const { dataDir } = settingsStore.load();
        const error = await deps.openFolder(dataDir);
        if (error) {
            return { ok: false, error: `Couldn't open the folder: ${error}` };
        }
        return { ok: true };
    }

    return {
        [INVOKE_CHANNELS.start]: () => session.start(),
        [INVOKE_CHANNELS.stop]: stop,
        [INVOKE_CHANNELS.retry]: () => session.retry(),
        [INVOKE_CHANNELS.getState]: () => session.getState(),
        [INVOKE_CHANNELS.getRooms]: () => rooms.latest,
        [INVOKE_CHANNELS.createResumeLink]: createResumeLink,
        [INVOKE_CHANNELS.openHostSeat]: openHostSeat,
        [INVOKE_CHANNELS.openExternal]: async (url) => {
            await deps.openExternal(checkExternalUrl(url, session.getState().url));
        },
        [INVOKE_CHANNELS.getSettings]: () => settingsStore.load(),
        [INVOKE_CHANNELS.saveSettings]: (changes) => settingsStore.save(checkSettingsChanges(changes)),
        [INVOKE_CHANNELS.chooseDataDir]: chooseDataDir,
        [INVOKE_CHANNELS.resetDataDir]: () => settingsStore.save({ dataDir: null }),
        [INVOKE_CHANNELS.openDataDir]: openDataDir,
        [INVOKE_CHANNELS.getUpdateStatus]: () => deps.appUpdater.getStatus(),
        [INVOKE_CHANNELS.downloadUpdate]: () => deps.appUpdater.download(),
        [INVOKE_CHANNELS.installUpdate]: () => deps.appUpdater.install(),
        [INVOKE_CHANNELS.getPowerStatus]: () => ({ onBattery: keepAwake.isOnBattery() }),
        [INVOKE_CHANNELS.getAppInfo]: () => ({ version: deps.appVersion }),
    };
}

/**
 * Wraps a handler so it runs only for the launcher window, and always answers with a promise.
 * @param {(event: any) => boolean} isTrustedSender
 * @param {(...args: unknown[]) => unknown} handler
 */
function guardSender(isTrustedSender, handler) {
    return async (/** @type {any} */ event, /** @type {unknown[]} */ ...args) => {
        if (!isTrustedSender(event)) {
            throw new Error('Untrusted IPC sender');
        }
        return handler(...args);
    };
}

// --- Registration --------------------------------------------------------------------------

/**
 * Pushes session, room, power and update changes to the renderer.
 * @param {IpcDependencies} deps
 * @param {RoomsCache} rooms
 * @returns {() => void} stops forwarding
 */
function forwardEvents(deps, rooms) {
    const { session, keepAwake, send } = deps;

    const onState = (/** @type {unknown} */ snapshot) => send(EVENT_CHANNELS.state, snapshot);
    const onUrlChanged = (/** @type {unknown} */ change) => send(EVENT_CHANNELS.urlChanged, change);
    const onRooms = (/** @type {RoomsCache['latest']} */ list) => {
        rooms.latest = list;
        send(EVENT_CHANNELS.rooms, list);
    };
    session.on('state', onState);
    session.on('url-changed', onUrlChanged);
    session.on('rooms', onRooms);

    const stopPower = keepAwake.onBatteryChange((onBattery) => {
        send(EVENT_CHANNELS.powerStatus, { onBattery });
    });
    const stopUpdateStatus = deps.appUpdater.onStatus((status) => send(EVENT_CHANNELS.updateStatus, status));

    return () => {
        session.removeListener('state', onState);
        session.removeListener('url-changed', onUrlChanged);
        session.removeListener('rooms', onRooms);
        stopPower();
        stopUpdateStatus();
    };
}

/**
 * Registers every launcher IPC handler and starts pushing events to the renderer.
 * @param {IpcDependencies} deps
 * @returns {() => void} removes the handlers and stops the events
 */
export function registerIpcHandlers(deps) {
    /** @type {RoomsCache} */
    const rooms = { latest: null };

    const handlers = createHandlers(deps, rooms);
    for (const [channel, handler] of Object.entries(handlers)) {
        deps.ipcMain.handle(channel, guardSender(deps.isTrustedSender, handler));
    }
    const stopForwarding = forwardEvents(deps, rooms);

    return () => {
        for (const channel of Object.keys(handlers)) {
            deps.ipcMain.removeHandler(channel);
        }
        stopForwarding();
    };
}
