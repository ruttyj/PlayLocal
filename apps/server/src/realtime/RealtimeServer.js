import { WebSocketServer } from 'ws';
import { ERROR_CODE, LIMITS, REALTIME_PATH, SERVER_MESSAGE, validateClientMessage } from '@play/protocol';
import { RateLimiter } from '../lib/RateLimiter.js';
import { sendMessage } from './sendMessage.js';

// The realtime endpoint: the WebSocket upgrade on REALTIME_PATH, with the identity cookie checked
// first, and each accepted socket's life. Every message is size-capped (by ws), rate-limited per
// socket, parsed, checked with the protocol's validateClientMessage and handed to the handler for
// its type (SocketHandlerRegistry). A heartbeat terminates sockets that stop answering pings.

// Per socket: at most this many messages in this window. A person tapping cards sends a few a
// second at most; a burst well past that is a broken or hostile client.
const RATE_LIMIT = { limit: 40, windowMs: 10 * 1000 };
const HEARTBEAT_MS = 30 * 1000;

// --- Upgrade handling ---------------------------------------------------

function getPathname(url) {
    try {
        return new URL(url, 'http://localhost').pathname;
    } catch {
        return null;
    }
}

/** Writes a minimal HTTP error response on a raw upgrade socket and closes it. */
function rejectUpgrade(socket, status, statusText, message) {
    const body = JSON.stringify({ code: ERROR_CODE.UNAUTHENTICATED, message });
    socket.end(
        `HTTP/1.1 ${status} ${statusText}\r\n`
        + 'Content-Type: application/json\r\n'
        + `Content-Length: ${Buffer.byteLength(body)}\r\n`
        + 'Connection: close\r\n'
        + '\r\n'
        + body,
    );
}

/** The parsed JSON in `raw`, or undefined when it isn't JSON. */
function parseJson(raw) {
    try {
        return JSON.parse(raw.toString());
    } catch {
        return undefined;
    }
}

// --- Server -------------------------------------------------------------

export class RealtimeServer {
    #webSocketServer;
    #identities;
    #channels;
    #handlers;
    #logger;
    #rateLimiter;
    #heartbeat = null;
    #isClosed = false;

    /**
     * `identities` is the IdentityService, `channels` the RoomChannels, `handlers` the
     * SocketHandlerRegistry and `logger` console-like. `now()` (ms) drives the rate limit.
     */
    constructor({ identities, channels, handlers, logger, now = Date.now }) {
        this.#identities = identities;
        this.#channels = channels;
        this.#handlers = handlers;
        this.#logger = logger;
        this.#rateLimiter = new RateLimiter({ ...RATE_LIMIT, now });
        this.#webSocketServer = new WebSocketServer({ noServer: true, maxPayload: LIMITS.MAX_MESSAGE_BYTES });
        this.#webSocketServer.on('connection', (socket) => this.#setUpSocket(socket));
    }

    /** Handles WebSocket upgrades on the HTTP server and starts the heartbeat. */
    attach(httpServer) {
        httpServer.on('upgrade', (request, socket, head) => this.#handleUpgrade(request, socket, head));
        this.#heartbeat = setInterval(() => this.#checkHeartbeats(), HEARTBEAT_MS);
        this.#heartbeat.unref();
    }

    /**
     * Stops the heartbeat and terminates every socket. Sockets finish closing after this returns,
     * when the database may already be closed, so from here on their messages and closes are
     * ignored instead of publishing.
     */
    close() {
        this.#isClosed = true;
        clearInterval(this.#heartbeat);
        for (const socket of this.#webSocketServer.clients) {
            socket.terminate();
        }
        this.#webSocketServer.close();
    }

    // --- Upgrades -------------------------------------------------------

    /** Accepts an identified upgrade on REALTIME_PATH; an unidentified one gets a 401, any other path is dropped. */
    #handleUpgrade(request, socket, head) {
        // Without a listener, an 'error' on the raw socket (the browser dropping it) would be an
        // uncaught exception and stop the server.
        const onSocketError = (error) => {
            this.#logger.warn(`Realtime upgrade socket error: ${error.message}`);
            socket.destroy();
        };
        socket.on('error', onSocketError);

        if (getPathname(request.url) !== REALTIME_PATH) {
            socket.destroy();
            return;
        }

        const caller = this.#identities.identify(request.headers.cookie);
        if (!caller) {
            rejectUpgrade(socket, 401, 'Unauthorized', 'Choose a name first');
            return;
        }

        this.#webSocketServer.handleUpgrade(request, socket, head, (webSocket) => {
            socket.off('error', onSocketError);
            webSocket.caller = caller;
            this.#webSocketServer.emit('connection', webSocket, request);
        });
    }

    // --- Sockets --------------------------------------------------------

    #setUpSocket(socket) {
        socket.rooms = new Set();
        socket.isAlive = true;
        socket.on('pong', () => {
            socket.isAlive = true;
        });
        socket.on('message', (raw) => this.receive(socket, raw));
        socket.on('close', () => this.disconnect(socket));
        socket.on('error', (error) => this.#logger.warn(`Realtime socket error: ${error.message}`));

        sendMessage(socket, { type: SERVER_MESSAGE.WELCOME, epoch: this.#channels.epoch, playerId: socket.caller.playerId });
    }

    /**
     * Handles one raw message from a socket. Public so tests can drive it with fake sockets
     * ({ caller, rooms, readyState: 1, send }).
     */
    receive(socket, raw) {
        if (this.#isClosed) {
            return;
        }
        if (!this.#rateLimiter.tryConsume(socket)) {
            this.#sendError(socket, ERROR_CODE.RATE_LIMITED, 'Too many messages; slow down');
            return;
        }

        const parsed = parseJson(raw);
        const checked = validateClientMessage(parsed);
        if (!checked.ok) {
            this.#sendError(socket, checked.error.code, checked.error.message, parsed?.requestId);
            return;
        }

        const handler = this.#handlers.get(checked.value.type);
        try {
            handler.handle(socket, checked.value);
        } catch (error) {
            this.#logger.error(`Realtime ${checked.value.type} failed`, error);
            this.#sendError(socket, ERROR_CODE.INTERNAL, 'Something went wrong', checked.value.requestId);
        }
    }

    /** The socket closed: its rooms lose it. Public so tests can close fake sockets. */
    disconnect(socket) {
        if (this.#isClosed) {
            return;
        }
        this.#rateLimiter.forget(socket);
        this.#channels.unsubscribeAll(socket);
    }

    #sendError(socket, code, message, requestId) {
        const error = { type: SERVER_MESSAGE.ERROR, code, message };
        if (typeof requestId === 'string') {
            error.requestId = requestId.slice(0, LIMITS.MAX_REQUEST_ID_LENGTH);
        }
        sendMessage(socket, error);
    }

    // A socket that didn't answer the last ping is gone (a phone that lost signal never sends a
    // close); terminating it lets its player show as offline.
    #checkHeartbeats() {
        for (const socket of this.#webSocketServer.clients) {
            if (!socket.isAlive) {
                socket.terminate();
                continue;
            }
            socket.isAlive = false;
            socket.ping();
        }
    }
}
