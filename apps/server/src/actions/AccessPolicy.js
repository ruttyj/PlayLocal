import { ERROR_CODE } from '@play/protocol';
import { ActionError } from '../domain/errors.js';

// Who may run an action on a room. Each action declares one access level:
//   'anyone' - any identified guest (join: the room code is the secret)
//   'member' - the caller is in the room
//   'host'   - the caller is the room's host, or the server host (who may moderate any room)
//   'system' - the server itself (the stale-room sweep); no check
// Stateless: `work` is the action's RoomUnitOfWork, with its room loaded.

export const SYSTEM_CALLER = Object.freeze({ playerId: null, displayName: 'system', isServerHost: true });

function notMember() {
    return new ActionError(403, ERROR_CODE.NOT_MEMBER, 'You are not in this room');
}

export class AccessPolicy {
    /** Whether the caller hosts the room: its host player, or the server host. */
    isHost(work) {
        return work.caller.isServerHost || work.room.hostPlayerId === work.caller.playerId;
    }

    /** Throws a 403 ActionError when the caller doesn't have `access` to the room. */
    check(work, access) {
        if (access === 'anyone' || access === 'system') {
            return;
        }

        if (access === 'member') {
            if (!work.findCallerMember()) {
                throw notMember();
            }
            return;
        }

        if (access === 'host') {
            if (this.isHost(work)) {
                return;
            }
            if (!work.findCallerMember()) {
                throw notMember();
            }
            throw new ActionError(403, ERROR_CODE.NOT_HOST, 'Only the host can do that');
        }

        // A typo in an action definition must not silently let everyone in.
        throw new Error(`Unknown access level: ${access}`);
    }
}
