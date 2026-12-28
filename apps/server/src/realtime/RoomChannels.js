import { ERROR_CODE, ROOM_STATUS, SERVER_MESSAGE } from '@play/protocol';
import { ActionError } from '../domain/errors.js';
import { sendMessage } from './sendMessage.js';

// Each room's live channel: which sockets hear it, and the numbered stream of messages they get.
//
// Every `room` and `match` message carries the server's epoch (random per boot) and the room's
// sequence number, which goes up by one per published message. A client that resubscribes with
// the epoch and seq it last saw gets `resync` when it missed anything (or the server restarted),
// then a fresh snapshot either way. Missed messages are not replayed: the snapshot is the state.
//
// A socket is a ws WebSocket (or a test fake) with `caller` ({ playerId, ... }) and `rooms` (a Set
// of subscribed room ids) set by RealtimeServer.

export class RoomChannels {
    // roomId -> Set of sockets
    #subscribers = new Map();
    // roomId -> the last seq published
    #seqs = new Map();
    #rooms;
    #matches;
    #presence;
    #voice;

    /**
     * `rooms` is the RoomService, `matches` the MatchService, `presence` the PresenceService and
     * `voice` the VoiceService: a socket that stops hearing a room leaves its voice chat too.
     */
    constructor({ rooms, matches, presence, voice, epoch }) {
        this.#rooms = rooms;
        this.#matches = matches;
        this.#presence = presence;
        this.#voice = voice;
        this.epoch = epoch;
    }

    // --- Subscribing ----------------------------------------------------

    /**
     * Starts the socket hearing the room, which its player must be a member of (else a 403
     * ActionError, which says so when another device took over their seat). Sends `subscribed`,
     * `resync` if the client's position is stale, then the room and, while a match is on or its
     * results show and the player has a seat in it, the match. `position` is { epoch, lastSeq }
     * (both null when the client has none).
     */
    subscribe(socket, roomId, position) {
        const { playerId } = socket.caller;
        const isMember = this.#rooms.seatOf(roomId, playerId) !== null;
        if (!isMember && this.#matches.hasLostSeat(roomId, playerId)) {
            throw new ActionError(403, ERROR_CODE.SEAT_MOVED, 'Your seat is being played from another device now');
        }
        if (!isMember) {
            throw new ActionError(403, ERROR_CODE.NOT_MEMBER, 'You are not in this room');
        }

        const isNew = !socket.rooms.has(roomId);
        if (isNew) {
            this.#subscribersOf(roomId).add(socket);
            socket.rooms.add(roomId);
        }

        const seq = this.#currentSeq(roomId);
        sendMessage(socket, { type: SERVER_MESSAGE.SUBSCRIBED, roomId, epoch: this.epoch, seq });
        if (isStale(position, this.epoch, seq)) {
            sendMessage(socket, { type: SERVER_MESSAGE.RESYNC, roomId });
        }
        this.#sendSnapshot(socket, roomId, seq);

        if (isNew && this.#presence.add(roomId, playerId)) {
            this.publishRoom(roomId);
        }
    }

    /**
     * Stops the socket hearing the room, and ends any voice session it holds there. Its player
     * going offline or leaving voice is published.
     */
    unsubscribe(socket, roomId) {
        const playerId = socket.caller.playerId;
        const hasLeftVoice = this.#voice.leave(roomId, playerId, socket);
        const wasSubscribed = this.#detach(socket, roomId);
        const hasGoneOffline = wasSubscribed && this.#presence.remove(roomId, playerId);
        if (hasLeftVoice || hasGoneOffline) {
            this.publishRoom(roomId);
        }
    }

    /**
     * Unsubscribes the socket from every room (it closed). A voice session can be held in a room
     * the socket never subscribed to (voiceJoin may arrive first), so those end here as well.
     */
    unsubscribeAll(socket) {
        for (const roomId of [...socket.rooms]) {
            this.unsubscribe(socket, roomId);
        }
        for (const roomId of this.#voice.leaveAll(socket)) {
            this.publishRoom(roomId);
        }
    }

    // --- Publishing -----------------------------------------------------

    /** Sends every subscriber the room as it is now. */
    publishRoom(roomId) {
        const subscribers = this.#subscribers.get(roomId);
        if (!subscribers) {
            return;
        }

        const room = this.#rooms.viewOf(roomId);
        const seq = this.#nextSeq(roomId);
        for (const socket of subscribers) {
            sendMessage(socket, { type: SERVER_MESSAGE.ROOM, roomId, epoch: this.epoch, seq, room });
        }
    }

    /** Sends every seated subscriber the match as their seat sees it, with `events` redacted for them. */
    publishMatch(roomId, matchId, events) {
        const subscribers = this.#subscribers.get(roomId);
        if (!subscribers) {
            return;
        }

        const seats = this.#matches.seatsOf(matchId);
        const seq = this.#nextSeq(roomId);
        for (const socket of subscribers) {
            const seat = seats.get(socket.caller.playerId);
            if (seat === undefined) {
                continue;
            }
            const match = this.#matches.viewFor(matchId, seat, events);
            sendMessage(socket, { type: SERVER_MESSAGE.MATCH, roomId, epoch: this.epoch, seq, match });
        }
    }

    /**
     * Ends the players' voice sessions, tells their sockets they're out of the room (left, kicked,
     * closed) and unsubscribes them. The caller publishes the room afterwards.
     */
    removePlayers(roomId, playerIds) {
        for (const playerId of playerIds) {
            this.#voice.removePlayer(roomId, playerId);
        }

        const subscribers = this.#subscribers.get(roomId);
        if (!subscribers || playerIds.length === 0) {
            return;
        }

        for (const socket of [...subscribers]) {
            const playerId = socket.caller.playerId;
            if (!playerIds.includes(playerId)) {
                continue;
            }
            sendMessage(socket, { type: SERVER_MESSAGE.REMOVED, roomId });
            this.#detach(socket, roomId);
            this.#presence.remove(roomId, playerId);
        }
    }

    // --- Closing --------------------------------------------------------

    /**
     * Lets go of a closed room's sequence number. Closing is final and removes every member, so
     * nobody can subscribe again and stale detection no longer needs it. An open room keeps its
     * seq even with nobody subscribed: dropping it would restart the numbers, and a client coming
     * back could then match a seq it last saw before the restart and miss its resync.
     */
    forgetRoom(roomId) {
        this.#seqs.delete(roomId);
        this.#voice.endRoom(roomId);
        this.#presence.forgetRoom(roomId);
    }

    /** Whether a sequence number is still kept for the room (tests check closed rooms are let go). */
    isNumbering(roomId) {
        return this.#seqs.has(roomId);
    }

    // --- Helpers --------------------------------------------------------

    #sendSnapshot(socket, roomId, seq) {
        const room = this.#rooms.viewOf(roomId);
        sendMessage(socket, { type: SERVER_MESSAGE.ROOM, roomId, epoch: this.epoch, seq, room });

        // In the lobby the last match is history: the room's summary of it is enough.
        const isShowingMatch = room.status === ROOM_STATUS.PLAYING || room.status === ROOM_STATUS.FINISHED;
        if (!isShowingMatch) {
            return;
        }

        const seat = this.#matches.seatsOf(room.match.id).get(socket.caller.playerId);
        if (seat === undefined) {
            return;
        }
        const match = this.#matches.viewFor(room.match.id, seat);
        if (match) {
            sendMessage(socket, { type: SERVER_MESSAGE.MATCH, roomId, epoch: this.epoch, seq, match });
        }
    }

    // Removes the socket from the room's subscribers; returns whether it was subscribed.
    #detach(socket, roomId) {
        if (!socket.rooms.delete(roomId)) {
            return false;
        }

        const subscribers = this.#subscribers.get(roomId);
        subscribers.delete(socket);
        if (subscribers.size === 0) {
            this.#subscribers.delete(roomId);
        }
        return true;
    }

    #subscribersOf(roomId) {
        let subscribers = this.#subscribers.get(roomId);
        if (!subscribers) {
            subscribers = new Set();
            this.#subscribers.set(roomId, subscribers);
        }
        return subscribers;
    }

    #currentSeq(roomId) {
        return this.#seqs.get(roomId) ?? 0;
    }

    #nextSeq(roomId) {
        const seq = this.#currentSeq(roomId) + 1;
        this.#seqs.set(roomId, seq);
        return seq;
    }
}

/** Whether a client's last position means it missed messages: another boot, or another seq. */
function isStale(position, epoch, seq) {
    if (position.epoch === null) {
        return false;
    }
    return position.epoch !== epoch || position.lastSeq !== seq;
}
