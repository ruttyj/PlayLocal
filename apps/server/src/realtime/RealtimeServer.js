import { WebSocketServer } from 'ws';
import { ERROR_CODE, LIMITS, REALTIME_PATH, SERVER_MESSAGE, validateClientMessage } from '@play/protocol';
import { RateLimiter } from '../lib/RateLimiter.js';
import { clientAddress } from '../lib/clientAddress.js';
import { sendMessage } from './sendMessage.js';

// The realtime endpoint: the WebSocket upgrade on REALTIME_PATH, with the page's Origin and the
// identity cookie checked first, and each accepted socket's life. Every message is size-capped (by ws), rate-limited per
// socket, parsed, checked with the protocol's validateClientMessage and handed to the handler for
// its type (SocketHandlerRegistry). A heartbeat terminates sockets that stop answering pings.
// Each player and each address may hold only so many sockets open at once, so one guest
// cookie can't open thousands of them on the host's PC.

const HEARTBEAT_MS = 30 * 1000;

// --- Connection counts --------------------------------------------------

/** How many sockets are open per key (a playerId or an address). */
class ConnectionCounter {
    #counts = new Map();

    count(key) {
        return this.#counts.get(key) ?? 0;
    }

    add(key) {
        this.#counts.set(key, this.count(key) + 1);
    }

    remove(key) {
        const remaining = this.count(key) - 1;
        if (remaining > 0) {
            this.#counts.set(key, remaining);
        } else {
            this.#counts.delete(key);
        }
    }
}

// --- Upgrade handling ---------------------------------------------------

function getPathname(url) {
    try {
        return new URL(url, 'http://localhost').pathname;
    } catch {
        return null;
    }
}

/**
 * Whether a browser page on `origin` may open a socket here. Browsers always send Origin on a
 * WebSocket upgrade and a page cannot forge it, so checking it stops another site's page from
 * opening a socket with the player's cookies. A request with no Origin is not from a browser
 * page (a script or test client holding the cookies anyway) and is let through.
 *   same origin: the page's host is the Host the request came to ("localhost:7100")
 *   public URL:  the page came through the tunnel ("https://x.trycloudflare.com"), whatever Host
 *                cloudflared forwarded
 */
export function isAllowedOrigin(origin, hostHeader, publicUrl) {
    if (origin === undefined) {
        return true;
    }

    let pageUrl;
    try {
        pageUrl = new URL(origin);
    } catch {
        return false;
    }

    const isSameHost = hostHeader !== undefined && pageUrl.host === hostHeader.toLowerCase();
    const isPublicUrl = publicUrl !== null && pageUrl.origin === publicUrl;
    return isSameHost || isPublicUrl;
}

/** Writes a minimal HTTP error response (protocol ErrorBody) on a raw upgrade socket and closes it. */
function rejectUpgrade(socket, { status, statusText, code, message }) {
    const body = JSON.stringify({ code, message });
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
    #publicUrl;
    #rateLimiter;
    #connectionLimits;
    #isTrustedProxy;
    #socketsByPlayer = new ConnectionCounter();
    #socketsByAddress = new ConnectionCounter();
    #heartbeat = null;
    #isClosed = false;

    /**
     * `identities` is the IdentityService, `channels` the RoomChannels, `handlers` the
     * SocketHandlerRegistry, `logger` console-like and `publicUrl` the PublicUrl (for the Origin
     * check). `rateLimit` is { limit, windowMs }: at most `limit` messages per socket in any
     * `windowMs` (config.realtimeRateLimit). `connectionLimits` is { perPlayer, perAddress }: the
     * most sockets one player and one address may have open (config.realtimeConnectionLimits).
     * `isTrustedProxy(address, hopIndex)` is Express's 'trust proxy fn', used to find a socket's
     * address behind the tunnel. `now()` (ms) drives the rate limit.
     */
    constructor({ identities, channels, handlers, logger, publicUrl, rateLimit, connectionLimits, isTrustedProxy, now = Date.now }) {
        this.#identities = identities;
        this.#channels = channels;
        this.#handlers = handlers;
        this.#logger = logger;
        this.#publicUrl = publicUrl;
        this.#rateLimiter = new RateLimiter({ ...rateLimit, now });
        this.#connectionLimits = connectionLimits;
        this.#isTrustedProxy = isTrustedProxy;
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

    /** Closes a player's open sockets: their sign-in was replaced, and these came in on the old one. */
    dropPlayer(playerId) {
        for (const socket of this.#webSocketServer.clients) {
            if (socket.caller.playerId === playerId) {
                socket.terminate();
            }
        }
    }

    // --- Upgrades -------------------------------------------------------

    /**
     * Accepts an identified upgrade on REALTIME_PATH. A page from another site gets a 403 and an
     * unidentified caller a 401; any other path is dropped.
     */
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

        const { origin, host } = request.headers;
        if (!isAllowedOrigin(origin, host, this.#publicUrl.get())) {
            rejectUpgrade(socket, {
                status: 403,
                statusText: 'Forbidden',
                code: ERROR_CODE.FORBIDDEN_ORIGIN,
                message: 'Open the game from this server\'s own address',
            });
            return;
        }

        const caller = this.#identities.identify(request.headers.cookie);
        if (!caller) {
            rejectUpgrade(socket, {
                status: 401,
                statusText: 'Unauthorized',
                code: ERROR_CODE.UNAUTHENTICATED,
                message: 'Choose a name first',
            });
            return;
        }

        const address = clientAddress(request, this.#isTrustedProxy);
        if (this.#isOverConnectionLimit(caller.playerId, address)) {
            rejectUpgrade(socket, {
                status: 429,
                statusText: 'Too Many Requests',
                code: ERROR_CODE.RATE_LIMITED,
                message: 'Too many open connections; close another tab first',
            });
            return;
        }
        this.#countConnection(socket, caller.playerId, address);

        this.#webSocketServer.handleUpgrade(request, socket, head, (webSocket) => {
            socket.off('error', onSocketError);
            webSocket.caller = caller;
            this.#webSocketServer.emit('connection', webSocket, request);
        });
    }

    #isOverConnectionLimit(playerId, address) {
        const { perPlayer, perAddress } = this.#connectionLimits;
        return this.#socketsByPlayer.count(playerId) >= perPlayer
            || this.#socketsByAddress.count(address) >= perAddress;
    }

    // Counted from the upgrade on and uncounted when the raw socket closes, which it does
    // whether the handshake fails or the WebSocket later closes. Counting before the handshake
    // finishes means a burst of upgrades can't all slip under the limit together.
    #countConnection(socket, playerId, address) {
        this.#socketsByPlayer.add(playerId);
        this.#socketsByAddress.add(address);
        socket.once('close', () => {
            this.#socketsByPlayer.remove(playerId);
            this.#socketsByAddress.remove(address);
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
