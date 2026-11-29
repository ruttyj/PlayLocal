import { SYSTEM_CALLER } from '../actions/AccessPolicy.js';

// Closes rooms nobody has used for a while, so abandoned rooms don't sit open with a live join
// code forever. A room is stale when it hasn't changed for `maxIdleMs` and nobody is online in it.
// Each close runs as a system room action, so members still subscribed are told and the closing
// is published like any other change.

export class RoomSweeper {
    #rooms;
    #presence;
    #runner;
    #closeHandler;
    #maxIdleMs;
    #now;
    #logger;

    /**
     * `rooms` is the RoomRepository, `presence` the PresenceService, `runner` the
     * RoomActionRunner and `closeHandler` from createCloseRoomHandler. `maxIdleMs` null turns the
     * sweep off. `now()` returns a Date.
     */
    constructor({ rooms, presence, runner, closeHandler, maxIdleMs, now, logger }) {
        this.#rooms = rooms;
        this.#presence = presence;
        this.#runner = runner;
        this.#closeHandler = closeHandler;
        this.#maxIdleMs = maxIdleMs;
        this.#now = now;
        this.#logger = logger;
    }

    get isEnabled() {
        return this.#maxIdleMs !== null;
    }

    /** Closes every stale room now. Returns the closed room ids. */
    sweep() {
        if (!this.isEnabled) {
            return [];
        }

        const idleSince = new Date(this.#now().getTime() - this.#maxIdleMs).toISOString();
        const closed = [];
        for (const room of this.#rooms.listOpenIdleSince(idleSince)) {
            if (this.#presence.hasAnyoneOnline(room.id)) {
                continue;
            }
            if (this.#close(room.id)) {
                closed.push(room.id);
            }
        }
        return closed;
    }

    // One failing room mustn't stop the rest of the sweep.
    #close(roomId) {
        try {
            const response = this.#runner.runHandler(this.#closeHandler, {
                caller: SYSTEM_CALLER,
                roomId,
                body: { reason: 'stale' },
            });
            return response.status === 200;
        } catch (error) {
            this.#logger.error(`Closing stale room ${roomId} failed`, error);
            return false;
        }
    }
}
