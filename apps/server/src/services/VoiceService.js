import { newId } from '../lib/random.js';

// Who is in each room's voice chat right now: one voice session per player, tied to the socket
// that joined. In memory only, like presence: a session ends when its socket closes, and after a
// restart nobody is in voice until their client joins again.
//
// The audio itself never touches the server (phones connect to each other); a session id is how
// peers address each other's signals. A player joining again (a reconnect, another tab) gets a
// new session id, which tells the other phones to set up a fresh connection.

export class VoiceService {
    // roomId -> Map(playerId -> { sessionId, socket })
    #rooms = new Map();

    // --- Joining and leaving -------------------------------------------

    /** Puts the player in the room's voice from `socket`, replacing any session they had. Returns the new session id. */
    join(roomId, playerId, socket) {
        const sessions = this.#sessionsOf(roomId);
        const sessionId = newId();
        sessions.set(playerId, { sessionId, socket });
        return sessionId;
    }

    /**
     * Ends the player's session, but only when it belongs to `socket` (an old tab leaving must
     * not end the session a newer one took over). Returns whether a session ended.
     */
    leave(roomId, playerId, socket) {
        const session = this.#rooms.get(roomId)?.get(playerId);
        if (!session || session.socket !== socket) {
            return false;
        }
        this.#remove(roomId, playerId);
        return true;
    }

    /** Ends the player's session whichever socket holds it (they left the room or were kicked). Returns whether one ended. */
    removePlayer(roomId, playerId) {
        if (!this.#rooms.get(roomId)?.has(playerId)) {
            return false;
        }
        this.#remove(roomId, playerId);
        return true;
    }

    /** Ends every session `socket` holds (it closed). Returns the ids of the rooms whose voice changed. */
    leaveAll(socket) {
        const changedRoomIds = [];
        for (const [roomId, sessions] of [...this.#rooms]) {
            for (const [playerId, session] of [...sessions]) {
                if (session.socket === socket) {
                    this.#remove(roomId, playerId);
                    changedRoomIds.push(roomId);
                }
            }
        }
        return changedRoomIds;
    }

    /** Ends every session in the room (voice turned off, or the room closed). Returns whether any ended. */
    endRoom(roomId) {
        return this.#rooms.delete(roomId);
    }

    // --- Reading --------------------------------------------------------

    /** [{ playerId, sessionId }] for everyone in the room's voice, in the order they joined. */
    participants(roomId) {
        const participants = [];
        for (const [playerId, session] of this.#rooms.get(roomId) ?? []) {
            participants.push({ playerId, sessionId: session.sessionId });
        }
        return participants;
    }

    /** The session `socket` holds for the player in the room, or null. */
    sessionOf(roomId, playerId, socket) {
        const session = this.#rooms.get(roomId)?.get(playerId);
        if (!session || session.socket !== socket) {
            return null;
        }
        return { playerId, sessionId: session.sessionId, socket: session.socket };
    }

    /** The session with this id in the room ({ playerId, sessionId, socket }), or null. */
    findSession(roomId, sessionId) {
        for (const [playerId, session] of this.#rooms.get(roomId) ?? []) {
            if (session.sessionId === sessionId) {
                return { playerId, sessionId, socket: session.socket };
            }
        }
        return null;
    }

    // --- Helpers --------------------------------------------------------

    #sessionsOf(roomId) {
        let sessions = this.#rooms.get(roomId);
        if (!sessions) {
            sessions = new Map();
            this.#rooms.set(roomId, sessions);
        }
        return sessions;
    }

    #remove(roomId, playerId) {
        const sessions = this.#rooms.get(roomId);
        sessions.delete(playerId);
        if (sessions.size === 0) {
            this.#rooms.delete(roomId);
        }
    }
}
