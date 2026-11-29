// Polls the running server's open rooms for the launcher's Rooms panel. GET /api/rooms lists
// every open room only for the server host, so the watcher first signs in as a guest named
// "Launcher" with the session's host token (POST /api/identity), keeps the two cookies that
// sets, and sends them with each poll. Game names come from GET /api/games, read once per run.
// In the app `fetch` is the global fetch; tests pass a fake.
//
// Events: 'rooms' (RoomSummary[]) after every successful poll. A failed poll emits nothing, so
// the panel keeps the last list; a 401 (the server forgot the guest) signs in again next time.
import { EventEmitter } from 'node:events';

export const LAUNCHER_DISPLAY_NAME = 'Launcher';
export const DEFAULT_POLL_INTERVAL_MS = 3000;
// One request may not hang the watcher, so each gets at most this long.
const REQUEST_TIMEOUT_MS = 5000;

/**
 * What the Rooms panel shows for one room.
 * @typedef {object} RoomSummary
 * @property {string} id
 * @property {string} code
 * @property {string} gameId
 * @property {string} gameName     the game's display name, or its id when the server didn't say
 * @property {string} status       the room's status, e.g. 'lobby'
 * @property {number} players      members in the room
 * @property {number} online       members connected right now
 * @property {string | null} matchStatus  the latest match's status, null before the first
 */

/**
 * @typedef {object} Timers
 * @property {(callback: () => void, ms: number) => unknown} setTimeout
 * @property {(handle: any) => void} clearTimeout
 */

/** @type {Timers} */
const GLOBAL_TIMERS = {
    setTimeout: (callback, ms) => setTimeout(callback, ms),
    clearTimeout: (handle) => clearTimeout(handle),
};

// --- Parsing -------------------------------------------------------------------------------

/**
 * The Cookie header that sends back what a response set, e.g.
 * ['play_id=abc; Path=/; HttpOnly', 'play_host=def; Path=/'] -> 'play_id=abc; play_host=def'.
 * @param {string[]} setCookieHeaders
 * @returns {string}
 */
export function cookieHeaderFrom(setCookieHeaders) {
    const pairs = [];
    for (const header of setCookieHeaders) {
        const [pair] = header.split(';');
        if (pair.includes('=')) {
            pairs.push(pair.trim());
        }
    }
    return pairs.join('; ');
}

/**
 * Game names by id, from the `games` array of GET /api/games (GameSummary[]).
 * @param {unknown} games
 * @returns {Map<string, string>}
 */
export function gameNamesFrom(games) {
    const names = new Map();
    if (!Array.isArray(games)) {
        return names;
    }

    for (const game of games) {
        if (typeof game?.id === 'string' && typeof game?.name === 'string') {
            names.set(game.id, game.name);
        }
    }
    return names;
}

/**
 * Counts what the panel needs from the server's RoomViews.
 * @param {unknown} rooms  the `rooms` array from GET /api/rooms
 * @param {Map<string, string>} [gameNames]  from gameNamesFrom
 * @returns {RoomSummary[]}
 */
export function summarizeRooms(rooms, gameNames = new Map()) {
    if (!Array.isArray(rooms)) {
        return [];
    }

    const summaries = [];
    for (const room of rooms) {
        const members = Array.isArray(room?.members) ? room.members : [];
        let online = 0;
        for (const member of members) {
            if (member?.online) {
                online += 1;
            }
        }

        const gameId = String(room.gameId);
        summaries.push({
            id: String(room.id),
            code: String(room.code),
            gameId,
            gameName: gameNames.get(gameId) ?? gameId,
            status: String(room.status),
            players: members.length,
            online,
            matchStatus: room.match?.status ?? null,
        });
    }
    return summaries;
}

// --- Watcher -------------------------------------------------------------------------------

/**
 * @typedef {object} RoomWatcherOptions
 * @property {Function} fetch        global fetch or a fake
 * @property {number} port           the local server's port
 * @property {string} hostToken      the session's host token
 * @property {number} [intervalMs]   between the end of one poll and the next
 * @property {Timers} [timers]       defaults to the global timers
 */

export class RoomWatcher extends EventEmitter {
    /** @type {RoomWatcherOptions} */
    #options;
    /** @type {Timers} */
    #timers;
    #running = false;
    /** @type {unknown} */
    #timer = null;
    // Counts start() calls, so a poll still in flight from before a stop() is dropped.
    #generation = 0;
    /** @type {string | null} */
    #cookieHeader = null;
    /** @type {Map<string, string> | null} */
    #gameNames = null;

    /** @param {RoomWatcherOptions} options */
    constructor(options) {
        super();
        this.#options = options;
        this.#timers = options.timers ?? GLOBAL_TIMERS;
    }

    get #baseUrl() {
        return `http://127.0.0.1:${this.#options.port}`;
    }

    /** Polls now and then every intervalMs until stop(). A second call does nothing. */
    start() {
        if (this.#running) {
            return;
        }

        this.#running = true;
        this.#generation += 1;
        this.#poll(this.#generation);
    }

    /** Stops polling; a poll in flight finishes without emitting. Safe to call repeatedly. */
    stop() {
        this.#running = false;
        this.#generation += 1;
        if (this.#timer !== null) {
            this.#timers.clearTimeout(this.#timer);
            this.#timer = null;
        }
    }

    /** @param {number} generation */
    async #poll(generation) {
        let rooms = null;
        try {
            rooms = await this.#fetchRooms();
        } catch {
            // The server is busy or restarting; the next poll tries again.
        }

        if (generation !== this.#generation) {
            return;
        }
        if (rooms !== null) {
            this.emit('rooms', rooms);
        }
        this.#scheduleNext(generation);
    }

    /** @param {number} generation */
    #scheduleNext(generation) {
        const intervalMs = this.#options.intervalMs ?? DEFAULT_POLL_INTERVAL_MS;
        this.#timer = this.#timers.setTimeout(() => {
            this.#timer = null;
            this.#poll(generation);
        }, intervalMs);
    }

    /**
     * The open rooms, or null when the guest has to sign in again first.
     * @returns {Promise<RoomSummary[] | null>}
     */
    async #fetchRooms() {
        if (this.#gameNames === null) {
            this.#gameNames = await this.#fetchGameNames();
        }
        if (this.#cookieHeader === null) {
            this.#cookieHeader = await this.#signIn();
        }

        const response = await this.#options.fetch(`${this.#baseUrl}/api/rooms`, {
            headers: { cookie: this.#cookieHeader },
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (response.status === 401) {
            this.#cookieHeader = null;
            return null;
        }
        if (!response.ok) {
            throw new Error(`GET /api/rooms answered ${response.status}`);
        }

        const body = await response.json();
        return summarizeRooms(body?.rooms, this.#gameNames);
    }

    /** The server's game names; GET /api/games needs no identity. */
    async #fetchGameNames() {
        const response = await this.#options.fetch(`${this.#baseUrl}/api/games`, {
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (!response.ok) {
            throw new Error(`GET /api/games answered ${response.status}`);
        }

        const body = await response.json();
        return gameNamesFrom(body?.games);
    }

    /** Becomes the server host as a "Launcher" guest; returns the Cookie header to send. */
    async #signIn() {
        const response = await this.#options.fetch(`${this.#baseUrl}/api/identity`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ displayName: LAUNCHER_DISPLAY_NAME, hostToken: this.#options.hostToken }),
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (!response.ok) {
            throw new Error(`POST /api/identity answered ${response.status}`);
        }
        return cookieHeaderFrom(response.headers.getSetCookie());
    }
}

/** @param {RoomWatcherOptions} options */
export function createRoomWatcher(options) {
    return new RoomWatcher(options);
}
