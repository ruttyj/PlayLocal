import { CLIENT_MESSAGE, ERROR_CODE, SERVER_MESSAGE } from '@play/protocol';
import { sendMessage } from '../sendMessage.js';

// The voice chat messages. The server never carries audio: it keeps track of who is in each
// room's voice (VoiceService, published in the RoomView) and passes WebRTC offers and answers
// between those phones, stamping who each one came from.

function failure(requestId, code, message) {
    return { type: SERVER_MESSAGE.RESULT, requestId, ok: false, error: { code, message } };
}

/** voiceJoin { requestId, roomId }: joins the room's voice, answered with `result` { sessionId }. */
export class VoiceJoinHandler {
    type = CLIENT_MESSAGE.VOICE_JOIN;
    #rooms;
    #voice;
    #channels;

    /** `rooms` is the RoomService, `voice` the VoiceService, `channels` the RoomChannels. */
    constructor({ rooms, voice, channels }) {
        this.#rooms = rooms;
        this.#voice = voice;
        this.#channels = channels;
    }

    handle(socket, message) {
        const { requestId, roomId } = message;
        const playerId = socket.caller.playerId;

        if (this.#rooms.seatOf(roomId, playerId) === null) {
            sendMessage(socket, failure(requestId, ERROR_CODE.NOT_MEMBER, 'You are not in this room'));
            return;
        }
        if (!this.#rooms.isVoiceAllowed(roomId)) {
            sendMessage(socket, failure(requestId, ERROR_CODE.VOICE_OFF, 'Voice chat is off in this room'));
            return;
        }

        const sessionId = this.#voice.join(roomId, playerId, socket);
        sendMessage(socket, { type: SERVER_MESSAGE.RESULT, requestId, ok: true, body: { sessionId } });
        this.#channels.publishRoom(roomId);
    }
}

/** voiceLeave { roomId }: leaves the room's voice. */
export class VoiceLeaveHandler {
    type = CLIENT_MESSAGE.VOICE_LEAVE;
    #voice;
    #channels;

    constructor({ voice, channels }) {
        this.#voice = voice;
        this.#channels = channels;
    }

    handle(socket, message) {
        if (this.#voice.leave(message.roomId, socket.caller.playerId, socket)) {
            this.#channels.publishRoom(message.roomId);
        }
    }
}

/**
 * voiceSignal { roomId, to, signal }: passes an offer or answer to another voice session in the
 * same room. Only a socket in that room's voice may send one. A signal for a session that has
 * just ended is dropped without an answer: the sender learns from the next room snapshot.
 */
export class VoiceSignalHandler {
    type = CLIENT_MESSAGE.VOICE_SIGNAL;
    #voice;

    constructor({ voice }) {
        this.#voice = voice;
    }

    handle(socket, message) {
        const { roomId, to, signal } = message;
        const sender = this.#voice.sessionOf(roomId, socket.caller.playerId, socket);
        if (sender === null) {
            return;
        }

        const target = this.#voice.findSession(roomId, to);
        const isForSomeoneElse = target !== null && target.sessionId !== sender.sessionId;
        if (!isForSomeoneElse) {
            return;
        }

        sendMessage(target.socket, {
            type: SERVER_MESSAGE.VOICE_SIGNAL,
            roomId,
            from: sender.sessionId,
            fromPlayerId: sender.playerId,
            signal,
        });
    }
}
