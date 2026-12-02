import { ERROR_CODE, ROOM_STATUS, validateActionBody } from '@play/protocol';
import { ActionError, fromCheckFailure } from '../domain/errors.js';
import { RoomUnitOfWork } from './RoomUnitOfWork.js';

// Runs one room action: in one database transaction it loads the room, checks the caller's access
// and the room's status, runs the handler and bumps the room's version. Only after that commits
// does it publish what changed through the realtime publisher. HTTP routes and realtime messages
// both come through here, so a room action behaves the same whichever way it arrives.

export class RoomActionRunner {
    /**
     * `database` runs the transaction; `repositories` go to each RoomUnitOfWork. `actions` is the
     * ActionRegistry, `accessPolicy` an AccessPolicy. `viewRoom(roomId)` returns the protocol
     * RoomView for responses. `getPublisher()` returns the RoomChannels publisher: a function
     * because the publisher is built by a later provider and itself needs room views. `logger` is
     * console-like and `now()` returns a Date.
     */
    constructor({ database, repositories, actions, accessPolicy, viewRoom, getPublisher, logger, now }) {
        this.database = database;
        this.repositories = repositories;
        this.actions = actions;
        this.accessPolicy = accessPolicy;
        this.viewRoom = viewRoom;
        this.getPublisher = getPublisher;
        this.logger = logger;
        this.now = now;
    }

    /**
     * Runs the registered action `name`. `request` is { caller, roomId, body }: the caller (from
     * IdentityService), the room (null only for create) and the unchecked body, which is checked
     * with the protocol's validateActionBody first.
     * Returns { status, body }: 200 with { room, ...extra }, or an error status with an ErrorBody.
     */
    runAction(name, { caller, roomId, body }) {
        const handler = this.actions.get(name);
        if (!handler) {
            return errorResponse(new ActionError(404, ERROR_CODE.UNKNOWN_ACTION, `There is no room action "${name}"`));
        }

        const checked = validateActionBody(name, body ?? {});
        if (!checked.ok) {
            return errorResponse(fromCheckFailure(checked.error));
        }

        const needsRoom = handler.createsRoom !== true;
        if (needsRoom && typeof roomId !== 'string') {
            return errorResponse(new ActionError(400, ERROR_CODE.BAD_REQUEST, `${name} needs a room`));
        }
        return this.runHandler(handler, { caller, roomId: needsRoom ? roomId : null, body: checked.value });
    }

    /**
     * Runs `handler`, which is { access, allowedStatuses, createsRoom?, handle(work, body) }:
     *   access          'anyone' | 'member' | 'host' | 'system' (see AccessPolicy)
     *   allowedStatuses room statuses the action runs in, or null for any
     *   createsRoom     true when there is no room yet (handle calls work.insertRoom)
     *   handle          does the work and may return extra response fields
     * Used directly for server-side actions (the stale-room sweep) that aren't in the registry.
     */
    runHandler(handler, { caller, roomId, body }) {
        const work = new RoomUnitOfWork({ repositories: this.repositories, caller, now: this.now });

        let extra;
        try {
            extra = this.database.transaction(() => this.#runInTransaction(work, handler, roomId, body));
        } catch (error) {
            work.rolledBack();
            if (error instanceof ActionError) {
                return errorResponse(error);
            }
            throw error;
        }

        this.#publish(work);
        return { status: 200, body: { room: this.viewRoom(work.room.id), ...extra } };
    }

    /** The transaction's body: checks, the handler, then the version bump. */
    #runInTransaction(work, handler, roomId, body) {
        if (roomId !== null) {
            work.loadRoom(roomId);
            this.accessPolicy.check(work, handler.access);
            work.requireStatus(handler.allowedStatuses);
        }

        const extra = handler.handle(work, body) || {};
        work.finish();
        return extra;
    }

    /**
     * Publishes a committed action. A failure here is logged rather than turned into an error
     * response: the action took effect, and the client would otherwise retry it.
     */
    #publish(work) {
        if (!work.hasChanges) {
            return;
        }

        try {
            const publisher = this.getPublisher();
            publisher.removePlayers(work.room.id, work.removedPlayerIds);
            publisher.publishRoom(work.room.id);
            for (const update of work.matchUpdates) {
                publisher.publishMatch(work.room.id, update.matchId, update.events);
            }
            if (work.room.status === ROOM_STATUS.CLOSED) {
                publisher.forgetRoom(work.room.id);
            }
        } catch (error) {
            this.logger.error(`Publishing room ${work.room.id} failed`, error);
        }
    }
}

function errorResponse(error) {
    return { status: error.status, body: error.toBody() };
}
