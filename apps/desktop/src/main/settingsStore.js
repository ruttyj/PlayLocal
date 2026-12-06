// The launcher's own settings, in settings.json in Electron's userData folder: which port the
// server should try first, where its data folder lives, how long new room codes are, and the
// TURN relay voice chat uses for phones that can't reach each other directly. All apply from the
// next Start, since the server reads them only when it boots.
//
// The relay's credential is kept here in plain text, like the rest of the file: it lives in the
// host's own user folder, and the server needs it as it is.
//
// The file is read on every load(), so it's never stale, and a missing, unreadable or hand-edited
// file falls back to the defaults value by value instead of failing the launcher.
import nodeFs from 'node:fs';
import path from 'node:path';

import { PREFERRED_PORT } from './portPicker.js';

export const SETTINGS_FILE = 'settings.json';
// Below 1024 needs admin rights on macOS and Linux, so the launcher never asks for one.
export const MIN_PORT = 1024;
export const MAX_PORT = 65535;
// The room code lengths the server accepts (LIMITS.ROOM_CODE_* in @play/protocol, which the
// launcher doesn't depend on). The server refuses anything else at boot.
export const MIN_ROOM_CODE_LENGTH = 4;
export const MAX_ROOM_CODE_LENGTH = 8;
export const DEFAULT_ROOM_CODE_LENGTH = 4;
// Long enough for any provider's URLs and credentials, short enough to refuse junk.
const MAX_VOICE_RELAY_TEXT = 1024;

/**
 * What the Settings screen shows.
 * @typedef {object} LauncherSettings
 * @property {number} preferredPort    tried first; a taken port falls back to a free one
 * @property {string} dataDir          the folder the server keeps play.db in
 * @property {boolean} isDefaultDataDir
 * @property {number} roomCodeLength   characters in a new room's code
 * @property {VoiceRelay | null} voiceRelay  the TURN relay for voice chat; null for none
 */

/**
 * A TURN relay with one fixed login (what providers such as metered.ca hand out).
 * @typedef {{ urls: string, username: string, credential: string }} VoiceRelay
 *   urls is comma-separated turn: / turns: URLs, as the server's VOICE_TURN_URLS takes them
 */

/**
 * What settings.json holds. A null dataDir means the default folder.
 * @typedef {{ preferredPort: number, dataDir: string | null, roomCodeLength: number,
 *   voiceRelay: VoiceRelay | null }} StoredSettings
 */

// --- Checks --------------------------------------------------------------------------------

/**
 * @param {unknown} port
 * @returns {port is number}
 */
export function isValidPort(port) {
    return Number.isInteger(port) && /** @type {number} */ (port) >= MIN_PORT && /** @type {number} */ (port) <= MAX_PORT;
}

/**
 * @param {unknown} length
 * @returns {length is number}
 */
export function isValidRoomCodeLength(length) {
    return Number.isInteger(length)
        && /** @type {number} */ (length) >= MIN_ROOM_CODE_LENGTH
        && /** @type {number} */ (length) <= MAX_ROOM_CODE_LENGTH;
}

/**
 * @param {unknown} text
 * @returns {text is string}
 */
function isRelayText(text) {
    return typeof text === 'string' && text.trim() !== '' && text.length <= MAX_VOICE_RELAY_TEXT;
}

/**
 * Whether every comma-separated URL is turn: or turns: with an address after it.
 * @param {string} urls
 */
function isTurnUrlList(urls) {
    const parts = urls.split(',').map((part) => part.trim()).filter((part) => part !== '');
    if (parts.length === 0) {
        return false;
    }
    for (const part of parts) {
        const isTurnUrl = /^turns?:.+/i.test(part);
        if (!isTurnUrl) {
            return false;
        }
    }
    return true;
}

/**
 * The relay with its text trimmed, or throws a TypeError naming what's wrong. null (no relay)
 * passes.
 * @param {unknown} relay
 * @returns {VoiceRelay | null}
 */
export function checkVoiceRelay(relay) {
    if (relay === null) {
        return null;
    }
    if (typeof relay !== 'object' || Array.isArray(relay)) {
        throw new TypeError('The voice relay must be { urls, username, credential } or null');
    }

    const record = /** @type {Record<string, unknown>} */ (relay);
    const hasAllText = isRelayText(record.urls) && isRelayText(record.username) && isRelayText(record.credential);
    if (!hasAllText) {
        throw new TypeError('The voice relay needs its URLs, a username and a credential');
    }
    const urls = /** @type {string} */ (record.urls).trim();
    if (!isTurnUrlList(urls)) {
        throw new TypeError('The voice relay URLs must start with turn: or turns:');
    }
    return {
        urls,
        username: /** @type {string} */ (record.username).trim(),
        credential: /** @type {string} */ (record.credential).trim(),
    };
}

/**
 * A missing, hand-edited or half-written relay in the file means no relay, rather than a
 * launcher that won't start.
 * @param {unknown} raw
 * @returns {VoiceRelay | null}
 */
function readVoiceRelay(raw) {
    if (raw === undefined) {
        return null;
    }
    try {
        return checkVoiceRelay(raw);
    } catch {
        return null;
    }
}

/**
 * @param {unknown} dataDir
 * @returns {dataDir is string}
 */
function isValidDataDir(dataDir) {
    return typeof dataDir === 'string' && path.isAbsolute(dataDir);
}

/**
 * The stored settings from the file's parsed JSON, with a default for every missing or bad value.
 * @param {unknown} raw
 * @returns {StoredSettings}
 */
function readStored(raw) {
    /** @type {StoredSettings} */
    const stored = { preferredPort: PREFERRED_PORT, dataDir: null, roomCodeLength: DEFAULT_ROOM_CODE_LENGTH, voiceRelay: null };
    if (typeof raw !== 'object' || raw === null) {
        return stored;
    }

    const record = /** @type {Record<string, unknown>} */ (raw);
    if (isValidPort(record.preferredPort)) {
        stored.preferredPort = record.preferredPort;
    }
    if (isValidDataDir(record.dataDir)) {
        stored.dataDir = record.dataDir;
    }
    if (isValidRoomCodeLength(record.roomCodeLength)) {
        stored.roomCodeLength = record.roomCodeLength;
    }
    stored.voiceRelay = readVoiceRelay(record.voiceRelay);
    return stored;
}

// --- Store ---------------------------------------------------------------------------------

/**
 * @param {object} input
 * @param {string} input.appDataDir       Electron's userData folder; settings.json goes here
 * @param {string} input.defaultDataDir   the data folder when none is chosen
 * @param {typeof nodeFs} [input.fs]
 * @param {(message: string) => void} [input.onWarning]  told when the file can't be read
 */
export function createSettingsStore({ appDataDir, defaultDataDir, fs = nodeFs, onWarning = () => {} }) {
    const filePath = path.join(appDataDir, SETTINGS_FILE);

    /** @returns {StoredSettings} */
    function readFile() {
        let text;
        try {
            text = fs.readFileSync(filePath, 'utf8');
        } catch (error) {
            if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'ENOENT') {
                onWarning(`Couldn't read ${filePath}: ${/** @type {Error} */ (error).message}`);
            }
            return readStored(null);
        }

        try {
            return readStored(JSON.parse(text));
        } catch {
            onWarning(`${filePath} is not valid JSON; using the default settings`);
            return readStored(null);
        }
    }

    /** @returns {LauncherSettings} */
    function load() {
        const stored = readFile();
        return {
            preferredPort: stored.preferredPort,
            dataDir: stored.dataDir ?? defaultDataDir,
            isDefaultDataDir: stored.dataDir === null,
            roomCodeLength: stored.roomCodeLength,
            voiceRelay: stored.voiceRelay,
        };
    }

    /**
     * Saves the given values over the current ones and returns the result. Throws a TypeError for
     * a bad value, so nothing invalid is ever written.
     * @param {{ preferredPort?: number, dataDir?: string | null, roomCodeLength?: number,
     *   voiceRelay?: VoiceRelay | null }} changes
     *   dataDir null resets it; voiceRelay null removes the relay
     * @returns {LauncherSettings}
     */
    function save(changes) {
        const next = readFile();
        if ('preferredPort' in changes) {
            if (!isValidPort(changes.preferredPort)) {
                throw new TypeError(`The port must be a whole number from ${MIN_PORT} to ${MAX_PORT}`);
            }
            next.preferredPort = changes.preferredPort;
        }
        if ('dataDir' in changes) {
            const isReset = changes.dataDir === null;
            if (!isReset && !isValidDataDir(changes.dataDir)) {
                throw new TypeError('The data folder must be an absolute path');
            }
            next.dataDir = /** @type {string | null} */ (changes.dataDir);
        }
        if ('roomCodeLength' in changes) {
            if (!isValidRoomCodeLength(changes.roomCodeLength)) {
                throw new TypeError(`The room code length must be a whole number from ${MIN_ROOM_CODE_LENGTH} to ${MAX_ROOM_CODE_LENGTH}`);
            }
            next.roomCodeLength = changes.roomCodeLength;
        }
        if ('voiceRelay' in changes) {
            next.voiceRelay = checkVoiceRelay(changes.voiceRelay);
        }

        fs.mkdirSync(appDataDir, { recursive: true });
        fs.writeFileSync(filePath, `${JSON.stringify(next, null, 2)}\n`);
        return load();
    }

    return { load, save };
}
