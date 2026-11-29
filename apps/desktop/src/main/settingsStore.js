// The launcher's own settings, in settings.json in Electron's userData folder: which port the
// server should try first, and where its data folder lives. Both apply from the next Start.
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

/**
 * What the Settings screen shows.
 * @typedef {object} LauncherSettings
 * @property {number} preferredPort    tried first; a taken port falls back to a free one
 * @property {string} dataDir          the folder the server keeps play.db in
 * @property {boolean} isDefaultDataDir
 */

/**
 * What settings.json holds. A null dataDir means the default folder.
 * @typedef {{ preferredPort: number, dataDir: string | null }} StoredSettings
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
    const stored = { preferredPort: PREFERRED_PORT, dataDir: null };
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
        };
    }

    /**
     * Saves the given values over the current ones and returns the result. Throws a TypeError for
     * a bad value, so nothing invalid is ever written.
     * @param {{ preferredPort?: number, dataDir?: string | null }} changes  dataDir null resets it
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

        fs.mkdirSync(appDataDir, { recursive: true });
        fs.writeFileSync(filePath, `${JSON.stringify(next, null, 2)}\n`);
        return load();
    }

    return { load, save };
}
