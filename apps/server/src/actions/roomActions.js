import { ROOM_ACTION, ROOM_STATUS } from '@play/protocol';
import { ActionRegistry } from './ActionRegistry.js';

// The room actions, wired to RoomService. Each is { access, allowedStatuses, handle(work, body) }
// (see RoomActionRunner#runHandler); `body` has already passed the protocol's validateActionBody.
// The rules live in RoomService; this file only says who may run what, and when.

const { LOBBY, PLAYING, FINISHED } = ROOM_STATUS;
const OPEN_STATUSES = [LOBBY, PLAYING, FINISHED];

/** An ActionRegistry with every room action, run through `rooms` (the RoomService). */
export function createRoomActions(rooms) {
    const actions = new ActionRegistry();

    actions.add(ROOM_ACTION.CREATE, {
        access: 'anyone',
        allowedStatuses: null,
        createsRoom: true,
        handle: (work, body) => rooms.create(work, body),
    });
    // RoomService.join checks the status itself: a member reconnecting may "join" in any status.
    actions.add(ROOM_ACTION.JOIN, {
        access: 'anyone',
        allowedStatuses: OPEN_STATUSES,
        handle: (work, body) => rooms.join(work, body),
    });
    actions.add(ROOM_ACTION.TAKE_SEAT, {
        access: 'anyone',
        allowedStatuses: [PLAYING, FINISHED],
        handle: (work, body) => rooms.takeSeat(work, body),
    });
    actions.add(ROOM_ACTION.LEAVE, {
        access: 'member',
        allowedStatuses: OPEN_STATUSES,
        handle: (work) => rooms.leave(work),
    });
    actions.add(ROOM_ACTION.KICK, {
        access: 'host',
        allowedStatuses: OPEN_STATUSES,
        handle: (work, body) => rooms.kick(work, body),
    });
    actions.add(ROOM_ACTION.SET_GAME, {
        access: 'host',
        allowedStatuses: [LOBBY],
        handle: (work, body) => rooms.setGame(work, body),
    });
    actions.add(ROOM_ACTION.SET_OPTIONS, {
        access: 'host',
        allowedStatuses: [LOBBY],
        handle: (work, body) => rooms.setOptions(work, body),
    });
    actions.add(ROOM_ACTION.READY, {
        access: 'member',
        allowedStatuses: [LOBBY],
        handle: (work, body) => rooms.setReady(work, body),
    });
    actions.add(ROOM_ACTION.START, {
        access: 'host',
        allowedStatuses: [LOBBY],
        handle: (work) => rooms.start(work),
    });
    actions.add(ROOM_ACTION.REMATCH, {
        access: 'host',
        allowedStatuses: [FINISHED],
        handle: (work) => rooms.rematch(work),
    });
    actions.add(ROOM_ACTION.RETURN_TO_LOBBY, {
        access: 'host',
        allowedStatuses: [PLAYING, FINISHED],
        handle: (work) => rooms.returnToLobby(work),
    });
    actions.add(ROOM_ACTION.COMMAND, {
        access: 'member',
        allowedStatuses: [PLAYING],
        handle: (work, body) => rooms.sendCommand(work, body),
    });
    // Voice chat may be switched and moderated in any open status: a match is when it matters most.
    actions.add(ROOM_ACTION.SET_VOICE, {
        access: 'host',
        allowedStatuses: OPEN_STATUSES,
        handle: (work, body) => rooms.setVoice(work, body),
    });
    actions.add(ROOM_ACTION.VOICE_MUTE, {
        access: 'host',
        allowedStatuses: OPEN_STATUSES,
        handle: (work, body) => rooms.setVoiceMute(work, body, true),
    });
    actions.add(ROOM_ACTION.VOICE_UNMUTE, {
        access: 'host',
        allowedStatuses: OPEN_STATUSES,
        handle: (work, body) => rooms.setVoiceMute(work, body, false),
    });

    return actions;
}

/** Closes a room as the server (the stale-room sweep). body: { reason } */
export function createCloseRoomHandler(rooms) {
    return {
        access: 'system',
        allowedStatuses: OPEN_STATUSES,
        handle: (work, body) => rooms.close(work, body.reason),
    };
}

/** Sends a room whose match could not be rebuilt back to the lobby, as the server. */
export function createAbandonMatchHandler(rooms) {
    return {
        access: 'system',
        allowedStatuses: [PLAYING],
        handle: (work) => rooms.abandonMatch(work, 'replay_failed'),
    };
}
