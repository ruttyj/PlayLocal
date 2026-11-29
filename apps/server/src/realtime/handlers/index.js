import { CLIENT_MESSAGE, ROOM_ACTION, SERVER_MESSAGE } from '@play/protocol';
import { ActionError } from '../../domain/errors.js';
import { sendMessage } from '../sendMessage.js';

// The handlers for each client message type. Messages reach them already checked by the
// protocol's validateClientMessage, so their fields have the right shape.

/** ping -> pong. Clients ping to keep proxies (and the tunnel) from closing an idle socket. */
export class PingHandler {
    type = CLIENT_MESSAGE.PING;

    handle(socket) {
        sendMessage(socket, { type: SERVER_MESSAGE.PONG });
    }
}

/** subscribe { roomId, epoch, lastSeq }: start hearing a room the player is in. */
export class SubscribeHandler {
    type = CLIENT_MESSAGE.SUBSCRIBE;
    #channels;

    constructor({ channels }) {
        this.#channels = channels;
    }

    handle(socket, message) {
        try {
            this.#channels.subscribe(socket, message.roomId, { epoch: message.epoch, lastSeq: message.lastSeq });
        } catch (error) {
            if (!(error instanceof ActionError)) {
                throw error;
            }
            sendMessage(socket, { type: SERVER_MESSAGE.ERROR, roomId: message.roomId, ...error.toBody() });
        }
    }
}

/** unsubscribe { roomId } */
export class UnsubscribeHandler {
    type = CLIENT_MESSAGE.UNSUBSCRIBE;
    #channels;

    constructor({ channels }) {
        this.#channels = channels;
    }

    handle(socket, message) {
        this.#channels.unsubscribe(socket, message.roomId);
    }
}

/** The runner's { status, body } as a `result` message for `requestId`. */
function resultMessage(requestId, response) {
    if (response.status === 200) {
        return { type: SERVER_MESSAGE.RESULT, requestId, ok: true, body: response.body };
    }
    return { type: SERVER_MESSAGE.RESULT, requestId, ok: false, error: response.body };
}

/** action { requestId, roomId, name, body }: a room action, answered with `result`. */
export class ActionHandler {
    type = CLIENT_MESSAGE.ACTION;
    #runner;

    constructor({ runner }) {
        this.#runner = runner;
    }

    handle(socket, message) {
        const response = this.#runner.runAction(message.name, {
            caller: socket.caller,
            roomId: message.roomId,
            body: message.body,
        });
        sendMessage(socket, resultMessage(message.requestId, response));
    }
}

/** command { requestId, roomId, command }: a game command, answered with `result`. */
export class CommandHandler {
    type = CLIENT_MESSAGE.COMMAND;
    #runner;

    constructor({ runner }) {
        this.#runner = runner;
    }

    handle(socket, message) {
        const response = this.#runner.runAction(ROOM_ACTION.COMMAND, {
            caller: socket.caller,
            roomId: message.roomId,
            body: { command: message.command },
        });
        sendMessage(socket, resultMessage(message.requestId, response));
    }
}
