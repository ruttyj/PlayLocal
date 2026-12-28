// Polls the running server's open rooms for the launcher's Rooms panel, through the host-only
// GET /api/host/rooms with the session's host token (hostApi.js). The server already counts each
// room's players and names its game. In the app `fetch` is the global fetch; tests pass a fake.
//
// Events: 'rooms' (RoomSummary[]) after every successful poll. A failed poll emits nothing, so
// the panel keeps the last list.
import { EventEmitter } from 'node:events';

import { HOST_REQUEST_TIMEOUT_MS, hostApiUrl, hostAuthHeaders } from './hostApi.js';

export const DEFAULT_POLL_INTERVAL_MS = 3000;

/**
 * @typedef {object} RoomPlayer
 * @property {string} playerId
 * @property {string} displayName
 * @property {boolean} online      connected right now
 */

/**
 * What the Rooms panel shows for one room (the server's HostRoomSummary).
 * @typedef {object} RoomSummary
 * @property {string} id
 * @property {string} code
 * @property {string} gameId
 * @property {string} gameName     the game's display name
 * @property {string} status       the room's status, e.g. 'lobby'
 * @property {number} players      members in the room
 * @property {number} online       members connected right now
 * @property {RoomPlayer[]} members  in seat order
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

/** @param {unknown} value */
function toCount(value) {
    if (Number.isInteger(value) && /** @type {number} */ (value) >= 0) {
        return /** @type {number} */ (value);
    }
    return 0;
}

/**
 * @param {unknown} members
 * @returns {RoomPlayer[]}
 */
function readMembers(members) {
    if (!Array.isArray(members)) {
        return [];
    }

    const players = [];
    for (const member of members) {
        if (typeof member?.playerId !== 'string') {
            continue;
        }
        players.push({
            playerId: member.playerId,
            displayName: String(member.displayName),
            online: member.online === true,
        });
    }
    return players;
}

/**
 * The panel's rooms from the `rooms` array of GET /api/host/rooms. Entries without an id are
 * skipped and odd fields made safe, so a server from another version can't break the panel.
 * @param {unknown} rooms
 * @returns {RoomSummary[]}
 */
export function readRoomSummaries(rooms) {
    if (!Array.isArray(rooms)) {
        return [];
    }

    const summaries = [];
    for (const room of rooms) {
        if (typeof room?.id !== 'string') {
            continue;
        }

        const gameId = String(room.gameId);
        summaries.push({
            id: room.id,
            code: String(room.code),
            gameId,
            gameName: typeof room.gameName === 'string' ? room.gameName : gameId,
            status: String(room.status),
            players: toCount(room.players),
            online: toCount(room.online),
            members: readMembers(room.members),
            matchStatus: typeof room.matchStatus === 'string' ? room.matchStatus : null,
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

    /** @param {RoomWatcherOptions} options */
    constructor(options) {
        super();
        this.#options = options;
        this.#timers = options.timers ?? GLOBAL_TIMERS;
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

    /** @returns {Promise<RoomSummary[]>} */
    async #fetchRooms() {
        const response = await this.#options.fetch(hostApiUrl(this.#options.port, '/rooms'), {
            headers: hostAuthHeaders(this.#options.hostToken),
            signal: AbortSignal.timeout(HOST_REQUEST_TIMEOUT_MS),
        });
        if (!response.ok) {
            throw new Error(`GET /api/host/rooms answered ${response.status}`);
        }

        const body = await response.json();
        return readRoomSummaries(body?.rooms);
    }
}

/** @param {RoomWatcherOptions} options */
export function createRoomWatcher(options) {
    return new RoomWatcher(options);
}
