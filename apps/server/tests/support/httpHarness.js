import WebSocket from 'ws';
import { REALTIME_PATH } from '@play/protocol';
import { createServer } from '../../src/app.js';
import { Database } from '../../src/database/Database.js';
import { createQuietLogger } from './quietLogger.js';
import { TEST_SEED, testConfig } from './serviceFixture.js';

// A real server listening on a free port, and clients that talk to it the way a browser does:
// HTTP with a cookie jar, and a WebSocket carrying the same cookies.

/**
 * Starts the server with `configOverrides` (pass a dataDir from makeDataDir for a file database
 * that survives a restart; without one the database is in memory). Returns { baseUrl, instance, logger, close }.
 */
export async function startTestServer(configOverrides = {}, options = {}) {
    const logger = createQuietLogger();
    const database = configOverrides.dataDir ? undefined : Database.openInMemory();
    const instance = createServer(testConfig(configOverrides), { logger, database, newSeed: () => TEST_SEED, ...options });
    await new Promise((resolve) => instance.server.listen(0, '127.0.0.1', resolve));
    const { port } = instance.server.address();

    return {
        baseUrl: `http://127.0.0.1:${port}`,
        instance,
        logger,
        close: () => instance.close(),
    };
}

// --- HTTP ---------------------------------------------------------------

/** A browser-like HTTP client: keeps the cookies the server sets and sends them back. */
export class HttpClient {
    #cookies = new Map();

    constructor(baseUrl) {
        this.baseUrl = baseUrl;
    }

    /** The Cookie header this client would send. */
    get cookieHeader() {
        const pairs = [];
        for (const [name, value] of this.#cookies) {
            pairs.push(`${name}=${value}`);
        }
        return pairs.join('; ');
    }

    /** Sends a request; `body` is sent as JSON (a string is sent as is). Returns { status, body }. */
    async request(method, path, body) {
        const headers = { cookie: this.cookieHeader };
        let payload;
        if (body !== undefined) {
            headers['content-type'] = 'application/json';
            payload = typeof body === 'string' ? body : JSON.stringify(body);
        }

        const response = await fetch(`${this.baseUrl}${path}`, { method, headers, body: payload });
        this.#keepCookies(response);
        const text = await response.text();
        return { status: response.status, body: text === '' ? null : JSON.parse(text) };
    }

    get(path) {
        return this.request('GET', path);
    }

    post(path, body = {}) {
        return this.request('POST', path, body);
    }

    patch(path, body) {
        return this.request('PATCH', path, body);
    }

    delete(path) {
        return this.request('DELETE', path);
    }

    /** Picks a display name (and optionally claims host with the token). Returns the identity. */
    async identify(displayName, hostToken) {
        const body = { displayName };
        if (hostToken !== undefined) {
            body.hostToken = hostToken;
        }
        const response = await this.post('/api/identity', body);
        if (response.status !== 200) {
            throw new Error(`identify failed: ${JSON.stringify(response.body)}`);
        }
        return response.body;
    }

    #keepCookies(response) {
        for (const header of response.headers.getSetCookie()) {
            const [pair] = header.split(';');
            const separator = pair.indexOf('=');
            this.#cookies.set(pair.slice(0, separator), pair.slice(separator + 1));
        }
    }
}

// --- Realtime -----------------------------------------------------------

/** A WebSocket client that queues what it receives and can wait for a message. */
export class RealtimeClient {
    #socket;
    #received = [];
    #waiters = [];
    #nextRequestId = 1;

    /**
     * Connects with the HttpClient's cookies, plus any extra `headers` (such as the
     * X-Forwarded-For a proxy would add); resolves once the server's welcome arrives.
     */
    static async connect(baseUrl, httpClient, { headers = {} } = {}) {
        const client = new RealtimeClient();
        const url = `${baseUrl.replace('http', 'ws')}${REALTIME_PATH}`;
        client.#socket = new WebSocket(url, { headers: { ...headers, cookie: httpClient.cookieHeader } });
        client.#socket.on('message', (raw) => client.#receive(JSON.parse(raw.toString())));
        await new Promise((resolve, reject) => {
            client.#socket.once('open', resolve);
            client.#socket.once('error', reject);
        });
        client.welcome = await client.next((message) => message.type === 'welcome');
        return client;
    }

    send(message) {
        this.#socket.send(JSON.stringify(message));
    }

    /** Every message received so far (taken ones included). */
    get received() {
        return this.#received.map((entry) => entry.data);
    }

    /**
     * Resolves with the first message from now on, or already received and not yet taken, that
     * matches `predicate`. Each message is taken once.
     */
    next(predicate, timeoutMs = 3000) {
        const index = this.#received.findIndex((message) => !message.taken && predicate(message.data));
        if (index !== -1) {
            this.#received[index].taken = true;
            return Promise.resolve(this.#received[index].data);
        }

        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('Timed out waiting for a realtime message')), timeoutMs);
            this.#waiters.push({ predicate, resolve, timer });
        });
    }

    /** Sends an action or command with a fresh requestId and resolves with its result message. */
    async request(message) {
        const requestId = String(this.#nextRequestId);
        this.#nextRequestId += 1;
        this.send({ ...message, requestId });
        return this.next((reply) => reply.type === 'result' && reply.requestId === requestId);
    }

    /** Calls `listener(code)` when the socket closes. */
    onClose(listener) {
        this.#socket.once('close', (code) => listener(code));
    }

    close() {
        this.#socket.close();
    }

    #receive(data) {
        const entry = { data, taken: false };
        this.#received.push(entry);

        const waiterIndex = this.#waiters.findIndex((waiter) => waiter.predicate(data));
        if (waiterIndex === -1) {
            return;
        }
        const [waiter] = this.#waiters.splice(waiterIndex, 1);
        clearTimeout(waiter.timer);
        entry.taken = true;
        waiter.resolve(data);
    }
}
