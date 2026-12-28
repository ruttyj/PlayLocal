import { ERROR_CODE } from '@play/protocol';
import { ActionError } from '../domain/errors.js';

// One room action's work on one room: the caller, the room, and what must happen once the action
// commits (or if it rolls back). Every room and member write goes through it, so it knows whether
// the room changed. RoomActionRunner runs it inside one database transaction and publishes what it
// recorded only after that commits.

export class RoomUnitOfWork {
    #repositories;
    #now;
    #changed = false;
    #rollbackHooks = [];

    /**
     * `repositories` is createRepositories()'s result. `caller` is { playerId, displayName,
     * isServerHost } (or SYSTEM_CALLER). `now()` returns a Date.
     */
    constructor({ repositories, caller, now }) {
        this.#repositories = repositories;
        this.#now = now;
        this.caller = caller;
        // The room acted on: set by loadRoom or insertRoom, and kept current by every room write.
        this.room = null;
        // What to publish after commit (runner only).
        this.matchUpdates = [];          // [{ matchId, events }] in order
        this.removedPlayerIds = [];      // members who left or were kicked
    }

    // --- The room -------------------------------------------------------

    /** Makes the room with this id the action's room, or throws a 404 room_not_found. */
    loadRoom(roomId) {
        const room = this.#repositories.rooms.get({ id: roomId });
        if (!room) {
            throw new ActionError(404, ERROR_CODE.ROOM_NOT_FOUND, 'Room not found');
        }
        this.room = room;
    }

    /** Inserts a new room (version 0) and makes it the action's room. */
    insertRoom(fields) {
        const timestamp = this.timestamp();
        this.room = this.#repositories.rooms.insert({ ...fields, version: 0, createdAt: timestamp, updatedAt: timestamp });
        this.#changed = true;
        return this.room;
    }

    /** Writes the fields of `changes` that differ from the room. */
    updateRoom(changes) {
        const diff = {};
        for (const [field, value] of Object.entries(changes)) {
            if (JSON.stringify(this.room[field]) !== JSON.stringify(value)) {
                diff[field] = value;
            }
        }
        if (Object.keys(diff).length === 0) {
            return;
        }

        this.room = this.#repositories.rooms.update({ id: this.room.id }, diff);
        this.#changed = true;
    }

    /** allowedStatuses: a list of room statuses, or null for any. Throws a 409 wrong_status otherwise. */
    requireStatus(allowedStatuses) {
        if (allowedStatuses === null || allowedStatuses.includes(this.room.status)) {
            return;
        }
        throw new ActionError(409, ERROR_CODE.WRONG_STATUS, `Not allowed while the room is ${this.room.status}`, {
            status: this.room.status,
        });
    }

    // --- Members --------------------------------------------------------

    /** The room's members in seat order, each with `displayName`. */
    listMembers() {
        return this.#repositories.members.listByRoom(this.room.id);
    }

    /** The caller's membership, or null. */
    findCallerMember() {
        return this.findMember(this.caller.playerId);
    }

    /** The member with this player id, or null. */
    findMember(playerId) {
        return this.listMembers().find((member) => member.playerId === playerId) ?? null;
    }

    /** The member with this player id, or a 404 player_not_found. */
    getMember(playerId) {
        const member = this.findMember(playerId);
        if (!member) {
            throw new ActionError(404, ERROR_CODE.PLAYER_NOT_FOUND, 'That player is not in this room');
        }
        return member;
    }

    addMember({ playerId, seat, role, voiceMuted = false }) {
        this.#repositories.members.insert({
            roomId: this.room.id,
            playerId,
            seat,
            role,
            ready: false,
            joinedAt: this.timestamp(),
            voiceMuted,
        });
        this.#changed = true;
    }

    updateMember(playerId, changes) {
        this.#repositories.members.update({ roomId: this.room.id, playerId }, changes);
        this.#changed = true;
    }

    removeMember(playerId) {
        this.#repositories.members.delete({ roomId: this.room.id, playerId });
        this.removedPlayerIds.push(playerId);
        this.#changed = true;
    }

    // --- After the action -----------------------------------------------

    /** Queues a match update to publish after commit: every seat gets `events`, redacted for it. */
    queueMatchUpdate(matchId, events) {
        this.matchUpdates.push({ matchId, events });
        this.#changed = true;
    }

    /**
     * Runs `hook` if the transaction rolls back. For in-memory state changed alongside the
     * database (a match runtime) that must be undone when the write it went with is.
     */
    onRollback(hook) {
        this.#rollbackHooks.push(hook);
    }

    /** The current time as an ISO timestamp. */
    timestamp() {
        return this.#now().toISOString();
    }

    // --- Runner only ----------------------------------------------------

    /** Ends the action's writes: bumps the room's version and updated_at once if anything changed. */
    finish() {
        if (!this.#changed) {
            return;
        }
        this.room = this.#repositories.rooms.update(
            { id: this.room.id },
            { version: this.room.version + 1, updatedAt: this.timestamp() },
        );
    }

    /** Whether the action changed the room (so its view must be published). */
    get hasChanges() {
        return this.#changed;
    }

    /** Runs the rollback hooks, newest first. */
    rolledBack() {
        for (const hook of [...this.#rollbackHooks].reverse()) {
            hook();
        }
    }
}
