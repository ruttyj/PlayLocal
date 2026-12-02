// One WebSocket to the server's realtime endpoint, kept open: it reconnects with backoff when the
// connection drops (a phone sleeping, the tunnel blinking), pings so proxies don't close it
// while idle, and pairs `action`/`command` requests with their `result` by requestId.
//
// A connection can also die without the browser noticing: after a network change the old TCP
// connection can stay OPEN for minutes while nothing gets through. So the server going quiet
// counts as a drop too: no answer within SILENCE_LIMIT_MS of a ping, or a request timing out.
import { CLIENT_MESSAGE, REALTIME_PATH, SERVER_MESSAGE } from '@play/protocol';
import { ApiError } from '../api/http.js';

const PING_EVERY_MS = 25_000;
const REQUEST_TIMEOUT_MS = 10_000;
// The server answers a ping at once, so this long without a word after one means the connection
// is dead rather than slow.
const SILENCE_LIMIT_MS = 10_000;
const FIRST_RETRY_MS = 500;
const MAX_RETRY_MS = 8_000;
// The WebSocket readyState for an open socket (the constant isn't on test fakes).
const OPEN = 1;

/** ws(s)://<this host>/api/realtime: relative to the page, so it works through the tunnel. */
export function realtimeUrl(location = globalThis.location) {
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${location.host}${REALTIME_PATH}`;
}

/** The delay before reconnect attempt `attempt` (0-based): 0.5s, 1s, 2s ... up to 8s. */
export function retryDelay(attempt) {
    return Math.min(MAX_RETRY_MS, FIRST_RETRY_MS * 2 ** attempt);
}

let requestCounter = 0;

function nextRequestId() {
    requestCounter += 1;
    return `r${Date.now().toString(36)}${requestCounter}`;
}

/**
 * options:
 *   url               the socket URL (realtimeUrl() by default)
 *   createSocket      (url) => WebSocket-like; tests pass a fake
 *   onMessage(msg)    every parsed server message except `result` and `pong`
 *   onStatus(status)  'connecting' | 'open' | 'reconnecting' | 'closed'
 *   onOpen()          after each (re)connect, to resubscribe
 */
export class RealtimeClient {
    #url;
    #createSocket;
    #onMessage;
    #onStatus;
    #onOpen;
    #socket = null;
    #attempt = 0;
    #retryTimer = null;
    #pingTimer = null;
    // Runs from a ping until the server next says anything; firing means the connection is dead.
    #silenceTimer = null;
    #isClosed = false;
    // requestId -> { resolve, reject, timer }
    #pending = new Map();

    constructor({ url = realtimeUrl(), createSocket = (target) => new WebSocket(target), onMessage, onStatus, onOpen }) {
        this.#url = url;
        this.#createSocket = createSocket;
        this.#onMessage = onMessage ?? (() => {});
        this.#onStatus = onStatus ?? (() => {});
        this.#onOpen = onOpen ?? (() => {});
    }

    get isOpen() {
        return this.#socket?.readyState === OPEN;
    }

    connect() {
        this.#isClosed = false;
        this.#open();
    }

    /** Closes for good (no reconnect) and fails every pending request. */
    close() {
        this.#isClosed = true;
        clearTimeout(this.#retryTimer);
        this.#stopPing();
        this.#failPending('The connection was closed');
        this.#socket?.close();
        this.#socket = null;
        this.#onStatus('closed');
    }

    /** Sends a message if the socket is open; returns whether it was sent. */
    send(message) {
        if (!this.isOpen) {
            return false;
        }
        this.#socket.send(JSON.stringify(message));
        return true;
    }

    /**
     * Sends a message that the server answers with `result`, adding a requestId. Resolves with
     * the result's body; rejects with an ApiError when refused, offline or unanswered.
     */
    request(message) {
        const requestId = nextRequestId();
        return new Promise((resolve, reject) => {
            if (!this.send({ ...message, requestId })) {
                reject(new ApiError({ status: 0, code: 'network', message: 'Not connected. Reconnecting…' }));
                return;
            }
            const socket = this.#socket;
            const timer = setTimeout(() => {
                this.#pending.delete(requestId);
                reject(new ApiError({ status: 0, code: 'timeout', message: 'The server didn\'t answer in time' }));
                this.#dropDeadSocket(socket);
            }, REQUEST_TIMEOUT_MS);
            this.#pending.set(requestId, { resolve, reject, timer });
        });
    }

    // --- Connection lifecycle ---------------------------------------------

    #open() {
        const isReconnect = this.#attempt > 0;
        this.#onStatus(isReconnect ? 'reconnecting' : 'connecting');

        const socket = this.#createSocket(this.#url);
        this.#socket = socket;
        socket.onopen = () => this.#handleOpen(socket);
        socket.onmessage = (event) => this.#handleMessageFrom(socket, event.data);
        socket.onclose = () => this.#handleClose(socket);
        // An error is always followed by a close, which does the work.
        socket.onerror = () => {};
    }

    #handleOpen(socket) {
        if (socket !== this.#socket) {
            return;
        }
        this.#attempt = 0;
        this.#startPing();
        this.#onStatus('open');
        this.#onOpen();
    }

    #handleClose(socket) {
        if (socket !== this.#socket) {
            return;
        }
        this.#stopPing();
        this.#failPending('The connection dropped');
        this.#socket = null;
        if (this.#isClosed) {
            return;
        }

        this.#onStatus('reconnecting');
        const delay = retryDelay(this.#attempt);
        this.#attempt += 1;
        this.#retryTimer = setTimeout(() => this.#open(), delay);
    }

    /**
     * Gives up on a socket that has gone quiet and reconnects. The socket's own close event can
     * take minutes to come on a dead connection, so this doesn't wait for it: the late event is
     * ignored, as it is no longer the current socket.
     */
    #dropDeadSocket(socket) {
        if (socket === null || socket !== this.#socket) {
            return;
        }
        socket.close();
        this.#handleClose(socket);
    }

    #failPending(message) {
        for (const [requestId, pending] of this.#pending) {
            clearTimeout(pending.timer);
            pending.reject(new ApiError({ status: 0, code: 'network', message }));
            this.#pending.delete(requestId);
        }
    }

    // --- Pings ----------------------------------------------------------------

    #startPing() {
        this.#stopPing();
        this.#pingTimer = setInterval(() => this.#ping(), PING_EVERY_MS);
    }

    // The silence limit is shorter than the ping interval, so the previous ping's timer has
    // always been settled by the time the next ping goes out.
    #ping() {
        if (!this.send({ type: CLIENT_MESSAGE.PING })) {
            return;
        }
        const socket = this.#socket;
        this.#silenceTimer = setTimeout(() => this.#dropDeadSocket(socket), SILENCE_LIMIT_MS);
    }

    #stopSilenceTimer() {
        clearTimeout(this.#silenceTimer);
        this.#silenceTimer = null;
    }

    #stopPing() {
        clearInterval(this.#pingTimer);
        this.#pingTimer = null;
        this.#stopSilenceTimer();
    }

    // --- Messages -----------------------------------------------------------

    // A socket given up on as dead may still deliver a late message; only the current one counts.
    #handleMessageFrom(socket, raw) {
        if (socket !== this.#socket) {
            return;
        }
        // Anything at all from the server shows the connection is alive, not only a pong.
        this.#stopSilenceTimer();
        this.#handleRaw(raw);
    }

    #handleRaw(raw) {
        let message;
        try {
            message = JSON.parse(raw);
        } catch {
            return;
        }

        if (message.type === SERVER_MESSAGE.PONG) {
            return;
        }
        if (message.type === SERVER_MESSAGE.RESULT) {
            this.#settle(message);
            return;
        }
        // An error that answers a request (a malformed one) settles it; others go to the app.
        if (message.type === SERVER_MESSAGE.ERROR && this.#pending.has(message.requestId)) {
            this.#settle({ requestId: message.requestId, ok: false, error: message });
            return;
        }
        this.#onMessage(message);
    }

    #settle({ requestId, ok, body, error }) {
        const pending = this.#pending.get(requestId);
        if (!pending) {
            return;
        }
        this.#pending.delete(requestId);
        clearTimeout(pending.timer);
        if (ok) {
            pending.resolve(body);
        } else {
            pending.reject(new ApiError({ status: 400, ...error }));
        }
    }
}
