// Who is online in which room: a player is online while at least one of their sockets is
// subscribed to the room. In memory only; after a restart everyone is offline until they
// reconnect, which is the truth.

export class PresenceService {
    // roomId -> Map(playerId -> number of subscribed sockets)
    #rooms = new Map();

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
        return true;
    }

    isOnline(roomId, playerId) {
        return (this.#rooms.get(roomId)?.get(playerId) ?? 0) > 0;
    }

    /** Whether anyone at all is online in the room. */
    hasAnyoneOnline(roomId) {
        return this.#rooms.has(roomId);
    }
}
