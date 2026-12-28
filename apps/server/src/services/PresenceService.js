// Who is online in which room: a player is online while at least one of their sockets is
// subscribed to the room. In memory only; after a restart everyone is offline until they
// reconnect, which is the truth. It also knows since when a player has been away, which decides
// when another device may take their seat (RoomService.takeSeat).

export class PresenceService {
    // roomId -> Map(playerId -> number of subscribed sockets)
    #rooms = new Map();
    // roomId -> Map(playerId -> when their last socket went, in ms)
    #leftAt = new Map();
    #now;
    #startedAt;

    /** `now()` returns a Date. */
    constructor({ now }) {
        this.#now = now;
        this.#startedAt = now().getTime();
    }

    /** Counts one more socket for the player. Returns true when that brought them online. */
    add(roomId, playerId) {
        let players = this.#rooms.get(roomId);
        if (!players) {
            players = new Map();
            this.#rooms.set(roomId, players);
        }

        const count = players.get(playerId) ?? 0;
        players.set(playerId, count + 1);
        return count === 0;
    }

    /** Counts one socket fewer. Returns true when that took the player offline. */
    remove(roomId, playerId) {
        const players = this.#rooms.get(roomId);
        const count = players?.get(playerId) ?? 0;
        if (count === 0) {
            return false;
        }

        if (count > 1) {
            players.set(playerId, count - 1);
            return false;
        }

        players.delete(playerId);
        if (players.size === 0) {
            this.#rooms.delete(roomId);
        }
        this.#rememberLeaving(roomId, playerId);
        return true;
    }

    #rememberLeaving(roomId, playerId) {
        let times = this.#leftAt.get(roomId);
        if (!times) {
            times = new Map();
            this.#leftAt.set(roomId, times);
        }
        times.set(playerId, this.#now().getTime());
    }

    isOnline(roomId, playerId) {
        return (this.#rooms.get(roomId)?.get(playerId) ?? 0) > 0;
    }

    /**
     * Since when the player has been away from the room, in ms, or null while they are online.
     * Someone not seen since the server started has been away since then, as far as it can know.
     */
    awaySince(roomId, playerId) {
        if (this.isOnline(roomId, playerId)) {
            return null;
        }
        return this.#leftAt.get(roomId)?.get(playerId) ?? this.#startedAt;
    }

    /** Lets go of a closed room's times. */
    forgetRoom(roomId) {
        this.#leftAt.delete(roomId);
    }

    /** Whether anyone at all is online in the room. */
    hasAnyoneOnline(roomId) {
        return this.#rooms.has(roomId);
    }
}
