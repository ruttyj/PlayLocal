// The launcher's "Start hosting" button: picks a port, starts the game server with a fresh host
// token, opens a cloudflared quick tunnel to it and keeps the laptop awake while players can
// reach it. The server, tunnel, room watcher and keep-awake come from injected factories, so
// tests use fakes.
//
// The tunnel counts as up, and its URL is shown, only once the URL answers from the internet
// (waitForPublicUrl, tunnelProbe.js), not as soon as cloudflared prints it. That can take many
// minutes. The tunnel is kept meanwhile, since a new one would start the wait again.
//
// Status: idle -> starting-server -> starting-tunnel -> waiting-for-link -> hosting. A tunnel that
// exits goes to tunnel-restarting, then back to waiting-for-link. From any of those, stopping ->
// idle (stop()) or stopping -> failed (a crash, a failed start, or the tunnel giving up). Failed means everything is already torn down; retry() starts from scratch.
//
// Events:
//   'state'       (snapshot)                every change of the snapshot except log lines
//   'log'         ({ source, line })        a server or tunnel output line ('server' | 'tunnel')
//   'url-changed' ({ previousUrl, url })    a restarted tunnel came up on a new URL, so players
//                                           must rescan
//   'rooms'       (rooms | null)            the running server's open rooms (roomWatcher.js);
//                                           null once the session stops or fails
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';

import {
    DEFAULT_RETRY_POLICY,
    didUrlChange,
    initialRetryState,
    recordConnected,
    recordFailure,
} from './retryPolicy.js';

/** @typedef {import('./retryPolicy.js').RetryPolicy} RetryPolicy */
/** @typedef {import('./retryPolicy.js').RetryState} RetryState */

/**
 * What the session needs from serverProcess. start() resolves once the server answers health
 * checks; stop() is idempotent and rejects a pending start(). 'exit' carries { code, expected }.
 * @typedef {object} ManagedServer
 * @property {() => Promise<void>} start
 * @property {() => Promise<void>} stop
 * @property {string[]} logLines
 * @property {(event: string, listener: (...args: any[]) => void) => unknown} on
 */

/**
 * What the session needs from tunnelProcess: like ManagedServer, but start() resolves with the
 * public URL, and start() may be called again after an unexpected exit.
 * @typedef {object} ManagedTunnel
 * @property {() => Promise<string>} start
 * @property {() => Promise<void>} stop
 * @property {string[]} logLines
 * @property {(event: string, listener: (...args: any[]) => void) => unknown} on
 */

/**
 * What the session needs from roomWatcher: polling that starts once the server is up and stops
 * with it. 'rooms' carries the latest room list.
 * @typedef {object} ManagedRoomWatcher
 * @property {() => void} start
 * @property {() => void} stop
 * @property {(event: string, listener: (...args: any[]) => void) => unknown} on
 */

/**
 * @typedef {object} KeepAwake
 * @property {() => void} start
 * @property {() => void} stop
 */

/**
 * @typedef {object} Timers
 * @property {(callback: () => void, ms: number) => unknown} setTimeout
 * @property {(handle: any) => void} clearTimeout
 */

/**
 * @typedef {object} HostingSessionOptions
 * @property {() => Promise<number>} pickPort
 * @property {number} [clientPort]  where players and the host's seat go, when that isn't the game
 *   server itself (devMode.js puts Vite in front of it)
 * @property {(input: { port: number, hostToken: string }) => ManagedServer} createServer
 *   called once per start
 * @property {(input: { port: number }) => ManagedTunnel} createTunnel  called once per start;
 *   the same tunnel is restarted after drops
 * @property {(input: { port: number, hostToken: string }) => ManagedRoomWatcher} [createRoomWatcher]
 *   called once per start, after the server answers; without it no rooms are reported
 * @property {(input: { port: number, hostToken: string, publicUrl: string | null }) => Promise<void>}
 *   [reportPublicUrl]  tells the server the tunnel's URL when it comes up and null when it drops
 *   or hosting stops (hostApi.js), so invite links use it; without it the server is never told
 * @property {(input: { port: number, hostToken: string, playerId: string }) =>
 *   Promise<{ code: string, lifetimeMs: number }>} requestResumeCode  asks the server for a
 *   player's one-time code (hostApi.js); called only by createResumeLink
 * @property {(input: { url: string, signal: AbortSignal,
 *   onCheckable: (isCheckable: boolean) => void }) => Promise<void>} [waitForPublicUrl]
 *   resolves once a new tunnel URL answers from the internet (tunnelProbe.js), and only rejects
 *   with the signal's reason when aborted. onCheckable says whether this computer can tell.
 *   Without it a URL counts as up as soon as the tunnel reports it
 * @property {KeepAwake} keepAwake
 * @property {() => string} [createHostToken]  defaults to 24 random bytes in base64url
 * @property {RetryPolicy} [retryPolicy]  defaults to DEFAULT_RETRY_POLICY
 * @property {() => number} [now]         defaults to Date.now
 * @property {Timers} [timers]            defaults to the global timers
 */

/**
 * @typedef {'idle' | 'starting-server' | 'starting-tunnel' | 'waiting-for-link' | 'hosting'
 *   | 'tunnel-restarting' | 'stopping' | 'failed'} HostingStatus
 */

/**
 * @typedef {object} RetryInfo  the restart the session is waiting to make
 * @property {number} attempt     1-based
 * @property {number} maxRetries
 * @property {number} delayMs
 */

/**
 * @typedef {object} HostingSnapshot
 * @property {HostingStatus} status
 * @property {number | null} port
 * @property {string | null} url          the live public URL, null while there is none that works.
 *   While waiting-for-link it is set only if this computer can't check it, so it may work or not
 * @property {string | null} previousUrl  the URL before the last change, for the rescan banner
 * @property {string | null} error        why the session failed
 * @property {RetryInfo | null} retry     set while waiting to restart the tunnel
 * @property {string[]} serverLog
 * @property {string[]} tunnelLog
 */

/**
 * One start's worth of state. stop() and failures abort it, which makes every late callback
 * from its server, tunnel or timer a no-op.
 * @typedef {object} Run
 * @property {boolean} aborted
 * @property {string} hostToken          this run's server host token
 * @property {RetryState} retryState
 * @property {string | null} lastUrl     the URL players last scanned
 * @property {(() => void) | null} cancelWait  ends a pending backoff early
 * @property {AbortController | null} urlCheck  the wait for a new URL to answer, while it runs
 * @property {ManagedServer | null} server
 * @property {ManagedTunnel | null} tunnel
 * @property {ManagedRoomWatcher | null} roomWatcher
 * @property {Promise<void>} publicUrlReports  the reports to the server so far, chained so they
 *   arrive in order; it never rejects
 */

/** @type {Timers} */
const GLOBAL_TIMERS = {
    setTimeout: (callback, ms) => setTimeout(callback, ms),
    clearTimeout: (handle) => clearTimeout(handle),
};

// --- Helpers -------------------------------------------------------------------------------

/**
 * Statuses in which players can reach the game, or will once the link works (again). Keep-awake
 * covers them all, so the laptop doesn't sleep through a long wait or a short drop.
 * @param {HostingStatus} status
 */
function isAwakeStatus(status) {
    return status === 'waiting-for-link' || status === 'hosting' || status === 'tunnel-restarting';
}

/**
 * Statuses in which the server answers on its port, so the host's own seat can be opened.
 * @param {HostingStatus} status
 */
function isServerUpStatus(status) {
    return status === 'starting-tunnel' || isAwakeStatus(status);
}

/** A host token the server accepts: well over its 16-character minimum. */
function randomHostToken() {
    return crypto.randomBytes(24).toString('base64url');
}

/**
 * The link that opens the host's own seat in their browser: the local server with the host
 * token in the query, which is how the server's own startup log presents it. Local on purpose,
 * so the token never travels through the tunnel.
 * @param {number} port
 * @param {string} hostToken
 */
export function buildHostSeatUrl(port, hostToken) {
    return `http://localhost:${port}/?hostToken=${encodeURIComponent(hostToken)}`;
}

/**
 * The link that opens a room as the player a one-time code is for. The web client trades the code
 * for that player's sign-in (apps/web/src/identity/resumeCode.js).
 * @param {string} address  the origin players reach the server on
 * @param {string} roomCode
 * @param {string} code
 */
export function buildResumeUrl(address, roomCode, code) {
    return `${address}/r/${encodeURIComponent(roomCode)}?resume=${encodeURIComponent(code)}`;
}

/** @param {unknown} error */
function messageOf(error) {
    if (error instanceof Error) {
        return error.message;
    }
    return String(error);
}

/**
 * @param {string} hostToken
 * @returns {Run}
 */
function createRun(hostToken) {
    return {
        aborted: false,
        hostToken,
        retryState: initialRetryState(),
        lastUrl: null,
        cancelWait: null,
        urlCheck: null,
        server: null,
        tunnel: null,
        roomWatcher: null,
        publicUrlReports: Promise.resolve(),
    };
}

/**
 * Stops the room watcher (it only polls), then the tunnel, so the public URL dies before the
 * server it points at, then the server. The server is stopped even when stopping the tunnel
 * fails; when both fail, the AggregateError keeps both causes.
 * @param {Run | null} run
 */
async function stopProcesses(run) {
    run?.roomWatcher?.stop();

    const errors = [];
    try {
        await run?.tunnel?.stop();
    } catch (error) {
        errors.push(error);
    }
    try {
        await run?.server?.stop();
    } catch (error) {
        errors.push(error);
    }

    if (errors.length === 1) {
        throw errors[0];
    }
    if (errors.length > 1) {
        throw new AggregateError(errors, 'Stopping both the tunnel and the server failed');
    }
}

// --- Hosting session -----------------------------------------------------------------------

export class HostingSession extends EventEmitter {
    /** @type {HostingSessionOptions} */
    #options;
    /** @type {RetryPolicy} */
    #policy;
    /** @type {() => number} */
    #now;
    /** @type {Timers} */
    #timers;

    /** @type {HostingStatus} */
    #status = 'idle';
    /** @type {number | null} */
    #port = null;
    /** @type {string | null} */
    #url = null;
    /** @type {string | null} */
    #previousUrl = null;
    /** @type {string | null} */
    #error = null;
    /** @type {RetryInfo | null} */
    #retry = null;

    /** @type {Run | null} */
    #run = null;
    /** @type {Promise<HostingSnapshot> | null} */
    #starting = null;
    /** @type {Promise<void> | null} */
    #stopping = null;
    /** @type {'idle' | 'failed'} */
    #stopTarget = 'idle';
    // Counts stop() calls, so a start queued behind a stop can tell it was cancelled.
    #stopRequests = 0;

    /** @param {HostingSessionOptions} options */
    constructor(options) {
        super();
        this.#options = options;
        this.#policy = options.retryPolicy ?? DEFAULT_RETRY_POLICY;
        this.#now = options.now ?? Date.now;
        this.#timers = options.timers ?? GLOBAL_TIMERS;
    }

    /** @returns {HostingSnapshot} */
    getState() {
        const run = this.#run;
        let retry = null;
        if (this.#retry !== null) {
            retry = { ...this.#retry };
        }

        return {
            status: this.#status,
            port: this.#port,
            url: this.#url,
            previousUrl: this.#previousUrl,
            error: this.#error,
            retry,
            serverLog: [...(run?.server?.logLines ?? [])],
            tunnelLog: [...(run?.tunnel?.logLines ?? [])],
        };
    }

    /**
     * The host's own seat (buildHostSeatUrl) while the server is up, else null. Kept out of the
     * snapshot so the host token stays in the main process.
     * @returns {string | null}
     */
    getHostSeatUrl() {
        const run = this.#run;
        const canOpen = run !== null && this.#port !== null && isServerUpStatus(this.#status);
        if (!canOpen) {
            return null;
        }
        return buildHostSeatUrl(this.#options.clientPort ?? this.#port, run.hostToken);
    }

    /**
     * A link that opens the room as this player, once, for one who lost their sign-in (a new
     * address, another phone). It is on the tunnel's address, or this computer's while there is
     * none; `tunnelUrl` says which. Null while the server isn't up; rejects when it refuses.
     * @param {{ playerId: string, roomCode: string }} player
     * @returns {Promise<{ url: string, tunnelUrl: string | null, lifetimeMs: number } | null>}
     */
    async createResumeLink({ playerId, roomCode }) {
        const run = this.#run;
        const port = this.#port;
        const canAsk = run !== null && port !== null && isServerUpStatus(this.#status);
        if (!canAsk) {
            return null;
        }

        const { hostToken } = run;
        const { code, lifetimeMs } = await this.#options.requestResumeCode({ port, hostToken, playerId });
        // Read after the answer: the tunnel can move to a new address in the meantime.
        const tunnelUrl = this.#url;
        const address = tunnelUrl ?? `http://localhost:${this.#options.clientPort ?? port}`;
        return { url: buildResumeUrl(address, roomCode, code), tunnelUrl, lifetimeMs };
    }

    /**
     * Starts hosting. Resolves with the snapshot once the session is hosting, failed, or was
     * stopped; it never rejects, because failures are reported in the state. Calls while
     * starting share one start; a call while stopping starts once the stop has finished.
     * @returns {Promise<HostingSnapshot>}
     */
    start() {
        if (this.#starting) {
            return this.#starting;
        }
        if (isAwakeStatus(this.#status)) {
            return Promise.resolve(this.getState());
        }

        this.#starting = this.#startWhenStopped(this.#stopRequests).finally(() => {
            this.#starting = null;
        });
        return this.#starting;
    }

    /**
     * The error screen's Retry button: starts again from scratch after a failure. Does nothing
     * in any other state.
     * @returns {Promise<HostingSnapshot>}
     */
    retry() {
        if (this.#status === 'failed') {
            return this.start();
        }
        return this.#starting ?? Promise.resolve(this.getState());
    }

    /**
     * Stops hosting: the tunnel first, then the server. Safe in any state, including mid-start
     * (the start is abandoned) and repeatedly (calls during a stop share it). Rejects only when
     * a child could not be stopped, after still trying to stop the other one, or when a 'state'
     * listener or keep-awake throws; it never throws synchronously.
     * @returns {Promise<void>}
     */
    stop() {
        this.#stopRequests += 1;
        if (this.#stopping) {
            this.#stopTarget = 'idle';
            return this.#stopping;
        }
        if (this.#status === 'failed') {
            return this.#resetFromFailed();
        }
        if (this.#status === 'idle') {
            return Promise.resolve();
        }
        return this.#tearDown('idle');
    }

    // --- Starting --------------------------------------------------------------------------

    /** @param {number} stopRequests  stop() calls seen when start() was called */
    async #startWhenStopped(stopRequests) {
        if (this.#stopping) {
            await this.#stopping.catch(() => {});
            if (stopRequests !== this.#stopRequests) {
                return this.getState();
            }
        }

        await this.#host();
        return this.getState();
    }

    async #host() {
        const run = this.#beginRun();
        try {
            await this.#bringUp(run);
        } catch (error) {
            this.#fail(run, error);
        }

        // A stop or failure during the start: resolve start() with where the teardown ends.
        if (this.#stopping) {
            await this.#stopping.catch(() => {});
        }
    }

    /** @param {Run} run */
    async #bringUp(run) {
        this.#setStatus('starting-server');
        const port = await this.#options.pickPort();
        if (run.aborted) {
            return;
        }

        this.#port = port;
        run.server = this.#createServer(run, port);
        await run.server.start();
        if (run.aborted) {
            return;
        }

        this.#startRoomWatcher(run, port);
        this.#setStatus('starting-tunnel');
        run.tunnel = this.#createTunnel(run, port);
        await this.#connectTunnel(run, run.tunnel);
    }

    #beginRun() {
        const createHostToken = this.#options.createHostToken ?? randomHostToken;
        const run = createRun(createHostToken());
        this.#run = run;
        this.#port = null;
        this.#url = null;
        this.#previousUrl = null;
        this.#error = null;
        this.#retry = null;
        return run;
    }

    /**
     * @param {Run} run
     * @param {number} port
     */
    #createServer(run, port) {
        const server = this.#options.createServer({ port, hostToken: run.hostToken });
        server.on('log', (line) => this.emit('log', { source: 'server', line }));
        server.on('exit', (exit) => this.#handleServerExit(run, exit));
        return server;
    }

    /**
     * @param {Run} run
     * @param {number} port
     */
    #startRoomWatcher(run, port) {
        if (!this.#options.createRoomWatcher) {
            return;
        }

        const watcher = this.#options.createRoomWatcher({ port, hostToken: run.hostToken });
        watcher.on('rooms', (rooms) => this.#handleRooms(run, rooms));
        run.roomWatcher = watcher;
        watcher.start();
    }

    /**
     * Passes on the current run's rooms. A run being torn down has already reported null.
     * @param {Run} run
     * @param {unknown} rooms
     */
    #handleRooms(run, rooms) {
        if (run !== this.#run || run.aborted) {
            return;
        }
        this.emit('rooms', rooms);
    }

    /**
     * @param {Run} run
     * @param {number} port
     */
    #createTunnel(run, port) {
        const tunnel = this.#options.createTunnel({ port: this.#options.clientPort ?? port });
        tunnel.on('log', (line) => this.emit('log', { source: 'tunnel', line }));
        tunnel.on('exit', (exit) => this.#handleTunnelExit(run, exit));
        return tunnel;
    }

    // --- Tunnel --------------------------------------------------------------------------------

    /**
     * Starts the tunnel, retrying failed starts per the retry policy. Throws when the policy
     * gives up; returns quietly when the run is aborted.
     * @param {Run} run
     * @param {ManagedTunnel} tunnel
     */
    async #connectTunnel(run, tunnel) {
        while (!run.aborted) {
            let url;
            try {
                url = await tunnel.start();
                run.retryState = recordConnected(run.retryState, this.#now());
                await this.#waitUntilUrlAnswers(run, url);
            } catch (error) {
                if (run.aborted) {
                    return;
                }
                await this.#backOff(run, error);
                continue;
            }

            if (!run.aborted) {
                this.#showUrl(run, url, 'hosting');
            }
            return;
        }
    }

    /**
     * Waits until `url` answers from the internet, however long that takes, so the link isn't
     * called ready before friends can use it. The host can already play on this computer.
     * Rejects when the tunnel exits meanwhile (a failed start) or the run is aborted.
     * @param {Run} run
     * @param {string} url
     */
    async #waitUntilUrlAnswers(run, url) {
        const waitForPublicUrl = this.#options.waitForPublicUrl;
        if (!waitForPublicUrl || run.aborted) {
            return;
        }

        const urlCheck = new AbortController();
        run.urlCheck = urlCheck;
        try {
            this.#retry = null;
            this.#setStatus('waiting-for-link');
            await waitForPublicUrl({
                url,
                signal: urlCheck.signal,
                onCheckable: (isCheckable) => this.#handleCheckable(run, url, isCheckable),
            });
        } finally {
            run.urlCheck = null;
        }
    }

    /**
     * Shows a URL this computer can't check, since it may well work, and hides it again once a
     * check does get through and finds it isn't working yet.
     * @param {Run} run
     * @param {string} url
     * @param {boolean} isCheckable
     */
    #handleCheckable(run, url, isCheckable) {
        const isShown = this.#url !== null;
        if (!isCheckable && !isShown) {
            this.#showUrl(run, url, 'waiting-for-link');
        }
        if (isCheckable && isShown) {
            this.#url = null;
            this.#emitState();
            this.#reportPublicUrl(run, null);
        }
    }

    /**
     * Counts a tunnel failure and waits out the backoff, or throws when the policy gives up.
     * @param {Run} run
     * @param {unknown} cause
     */
    async #backOff(run, cause) {
        const { state, decision } = recordFailure(run.retryState, this.#now(), this.#policy);
        run.retryState = state;
        if (decision.type === 'give-up') {
            throw new Error(`The tunnel failed ${decision.failures} times in a row. Last error: ${messageOf(cause)}`);
        }

        this.#retry = { attempt: decision.attempt, maxRetries: this.#policy.maxRetries, delayMs: decision.delayMs };
        this.#emitState();
        await this.#wait(run, decision.delayMs);
    }

    /**
     * Resolves after `ms`, or as soon as the run is aborted.
     * @param {Run} run
     * @param {number} ms
     * @returns {Promise<void>}
     */
    #wait(run, ms) {
        return new Promise((resolve) => {
            const handle = this.#timers.setTimeout(() => {
                run.cancelWait = null;
                resolve();
            }, ms);
            run.cancelWait = () => {
                this.#timers.clearTimeout(handle);
                run.cancelWait = null;
                resolve();
            };
        });
    }

    /**
     * Shows `url` and tells the server, so its invite links use it.
     * @param {Run} run
     * @param {string} url
     * @param {'waiting-for-link' | 'hosting'} status
     */
    #showUrl(run, url, status) {
        const previousUrl = run.lastUrl;
        const urlChanged = didUrlChange(previousUrl, url);
        run.lastUrl = url;

        this.#url = url;
        this.#retry = null;
        if (urlChanged) {
            this.#previousUrl = previousUrl;
        }
        this.#setStatus(status);
        this.#reportPublicUrl(run, url);

        if (urlChanged) {
            this.emit('url-changed', { previousUrl, url });
        }
    }

    /**
     * Queues telling the run's server its public URL (null: none right now). A failure is only
     * logged: invite links then fall back to the address the page was opened on.
     * @param {Run} run
     * @param {string | null} publicUrl
     */
    #reportPublicUrl(run, publicUrl) {
        const report = this.#options.reportPublicUrl;
        const port = this.#port;
        if (!report || port === null) {
            return;
        }

        run.publicUrlReports = run.publicUrlReports
            .then(() => report({ port, hostToken: run.hostToken, publicUrl }))
            .catch((error) => {
                this.emit('log', { source: 'server', line: `Could not tell the server its public URL: ${messageOf(error)}` });
            });
    }

    /**
     * A drop while hosting restarts the tunnel. An exit while waiting for a new URL to answer
     * fails that start, which #connectTunnel then retries like any other. Exits during start() are
     * handled by the failed start() instead, and exits caused by stop() are expected.
     * @param {Run} run
     * @param {{ code: number | null, expected: boolean }} exit
     */
    #handleTunnelExit(run, { code, expected }) {
        const { urlCheck } = run;
        const isUp = urlCheck !== null || this.#status === 'hosting';
        const isDrop = isUp && !expected && !run.aborted;
        if (!isDrop) {
            return;
        }

        const cause = new Error(`cloudflared exited with code ${code}`);
        urlCheck?.abort(cause);
        this.#url = null;
        this.#setStatus('tunnel-restarting');
        this.#reportPublicUrl(run, null);
        if (urlCheck === null) {
            this.#restartTunnel(run, cause);
        }
    }

    /**
     * @param {Run} run
     * @param {Error} cause
     */
    async #restartTunnel(run, cause) {
        try {
            await this.#backOff(run, cause);
            await this.#connectTunnel(run, /** @type {ManagedTunnel} */ (run.tunnel));
        } catch (error) {
            this.#fail(run, error);
        }
    }

    // --- Failure and stopping --------------------------------------------------------------

    /**
     * @param {Run} run
     * @param {{ code: number | null, expected: boolean }} exit
     */
    #handleServerExit(run, { code, expected }) {
        if (expected) {
            return;
        }
        this.#fail(run, new Error(`The game server stopped unexpectedly (exit code ${code})`));
    }

    /**
     * Tears the run down and ends in failed. Ignored for a run that is already stopping, so a
     * crash caused by the teardown isn't reported as the reason.
     * @param {Run} run
     * @param {unknown} error
     */
    #fail(run, error) {
        if (run !== this.#run || run.aborted) {
            return;
        }

        this.#error = messageOf(error);
        // Nobody waits on this teardown, so a cleanup failure is added to the reported error.
        this.#tearDown('failed')
            .catch((cleanupError) => this.#reportCleanupFailure(cleanupError))
            .catch(() => {});
    }

    /** @param {unknown} cleanupError */
    #reportCleanupFailure(cleanupError) {
        // A stop() during the teardown ends in idle, and its caller gets the error instead.
        if (this.#status !== 'failed') {
            return;
        }

        this.#error = `${this.#error}. Stopping it also failed: ${messageOf(cleanupError)}`;
        this.#emitState();
    }

    /**
     * Aborts the current run and stops its processes, then settles in `target`.
     * @param {'idle' | 'failed'} target
     */
    #tearDown(target) {
        const run = this.#run;
        this.#stopTarget = target;
        if (run) {
            run.aborted = true;
            run.cancelWait?.();
            run.urlCheck?.abort(new Error('Hosting stopped'));
        }

        this.#url = null;
        this.#retry = null;
        this.#stopping = this.#stopRun(run, target).finally(() => {
            this.#stopping = null;
            this.#finishStop(this.#stopTarget);
        });
        return this.#stopping;
    }

    /**
     * Reports 'stopping', then stops the processes. They are stopped even when the report
     * throws (a 'state' listener or keep-awake failing), so children never outlive a stop; the
     * throw then rejects the stop instead.
     * @param {Run | null} run
     * @param {'idle' | 'failed'} target
     */
    async #stopRun(run, target) {
        try {
            this.#setStatus('stopping');
            // The rooms end with the run, so a later start never shows this run's list.
            this.emit('rooms', null);
        } finally {
            await this.#clearPublicUrl(run, target);
            await stopProcesses(run);
        }
    }

    /**
     * On a stop() after the server was told a public URL, clears it before the tunnel goes, so
     * no new invite links point at a dead tunnel. A failure teardown skips it: the server may be
     * the thing that crashed.
     * @param {Run | null} run
     * @param {'idle' | 'failed'} target
     */
    async #clearPublicUrl(run, target) {
        const wasReported = run !== null && run.lastUrl !== null;
        if (target !== 'idle' || !wasReported) {
            return;
        }

        this.#reportPublicUrl(run, null);
        await run.publicUrlReports;
    }

    // async, so a throwing 'state' listener rejects stop() instead of throwing out of it.
    async #resetFromFailed() {
        this.#finishStop('idle');
    }

    /** @param {'idle' | 'failed'} target */
    #finishStop(target) {
        this.#port = null;
        this.#previousUrl = null;
        if (target === 'idle') {
            this.#error = null;
        }
        this.#setStatus(target);
    }

    // --- State -----------------------------------------------------------------------------

    /**
     * Changes status and keeps keep-awake in step: on when entering hosting, off when leaving.
     * @param {HostingStatus} status
     */
    #setStatus(status) {
        const wasAwake = isAwakeStatus(this.#status);
        const isAwake = isAwakeStatus(status);
        this.#status = status;

        // The new status is reported even when keep-awake throws.
        try {
            if (isAwake && !wasAwake) {
                this.#options.keepAwake.start();
            }
            if (wasAwake && !isAwake) {
                this.#options.keepAwake.stop();
            }
        } finally {
            this.#emitState();
        }
    }

    #emitState() {
        this.emit('state', this.getState());
    }
}

/** @param {HostingSessionOptions} options */
export function createHostingSession(options) {
    return new HostingSession(options);
}

// --- Quit cleanup --------------------------------------------------------------------------

const DEFAULT_QUIT_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];

/**
 * @typedef {object} QuitApp  Electron's `app`, or a fake
 * @property {(event: string, listener: (...args: any[]) => void) => unknown} on
 * @property {(event: string, listener: (...args: any[]) => void) => unknown} removeListener
 * @property {() => void} quit
 */

/**
 * @typedef {object} SignalTarget  `process`, or a fake
 * @property {(event: string, listener: (...args: any[]) => void) => unknown} on
 * @property {(event: string, listener: (...args: any[]) => void) => unknown} removeListener
 */

/** @param {unknown} error */
function logCleanupError(error) {
    console.error('Stopping the hosting session on quit failed:', error);
}

/**
 * @typedef {object} QuitSession  the HostingSession, or a fake
 * @property {() => Promise<void>} stop
 * @property {() => { status: HostingStatus }} getState
 */

/**
 * @typedef {object} QuitCleanupInput
 * @property {QuitSession} session
 * @property {QuitApp} app
 * @property {SignalTarget} [signalTarget]
 * @property {string[]} [signals]                    defaults to SIGINT, SIGTERM and SIGHUP
 * @property {(error: unknown) => void} [onError]    defaults to console.error
 * @property {() => Promise<boolean>} [confirmQuit]  asks "Stop hosting and quit?" and resolves
 *   true to quit; defaults to quitting without asking
 */

/** @typedef {Required<Pick<QuitCleanupInput, 'session' | 'app' | 'onError' | 'confirmQuit'>>} QuitCleanupParts */

async function confirmWithoutAsking() {
    return true;
}

/**
 * Whether the session has anything to stop. Failed is torn down already.
 * @param {QuitSession} session
 */
function isSessionActive(session) {
    const { status } = session.getState();
    return status !== 'idle' && status !== 'failed';
}

/**
 * Runs one quit at a time: ask (not for a signal), stop the session, then quit for real.
 * Phases: running -> asking -> stopping -> quitting -> running. Going back to running after
 * the re-issued quit means a quit that something else cancelled asks and stops again next time.
 */
class QuitCleanup {
    /** @type {'running' | 'asking' | 'stopping' | 'quitting'} */
    #phase = 'running';
    /** @type {QuitCleanupParts} */
    #parts;

    /** @param {QuitCleanupParts} parts */
    constructor(parts) {
        this.#parts = parts;
    }

    /** @param {{ preventDefault(): void }} event */
    handleBeforeQuit(event) {
        if (this.#phase === 'quitting') {
            return;
        }

        const isQuitPending = this.#phase === 'asking' || this.#phase === 'stopping';
        if (isQuitPending) {
            event.preventDefault();
            return;
        }
        if (!isSessionActive(this.#parts.session)) {
            return;
        }

        event.preventDefault();
        this.#askThenQuit();
    }

    // Nobody can answer a prompt for a signal, so it quits without asking, even mid-prompt.
    handleSignal() {
        this.#stopThenQuit();
    }

    async #askThenQuit() {
        this.#phase = 'asking';
        const confirmed = await this.#confirm();
        if (this.#phase !== 'asking') {
            // A signal took over while the prompt was open.
            return;
        }
        if (!confirmed) {
            this.#phase = 'running';
            return;
        }

        await this.#stopThenQuit();
    }

    /**
     * A prompt that fails counts as yes, so the user can always quit.
     * @returns {Promise<boolean>}
     */
    async #confirm() {
        try {
            return await this.#parts.confirmQuit();
        } catch (error) {
            this.#parts.onError(error);
            return true;
        }
    }

    async #stopThenQuit() {
        const isAlreadyStopping = this.#phase === 'stopping' || this.#phase === 'quitting';
        if (isAlreadyStopping) {
            return;
        }

        this.#phase = 'stopping';
        try {
            await this.#parts.session.stop();
        } catch (error) {
            this.#parts.onError(error);
        }

        // app.quit() emits 'before-quit' synchronously, so 'quitting' lets exactly that one through.
        this.#phase = 'quitting';
        try {
            this.#parts.app.quit();
        } finally {
            this.#phase = 'running';
        }
    }
}

/**
 * Makes every way out of the app stop hosting first, so cloudflared and the server never
 * outlive the launcher. While the session is active, 'before-quit' is cancelled
 * and confirmQuit() asks "Stop hosting and quit?"; on yes the session is stopped and quit is
 * requested again, on no the app keeps hosting. Cmd+Q, the menu Quit and closing every window
 * all arrive as 'before-quit', so they share the one prompt; process signals stop and quit
 * without asking. A quit while idle or failed goes straight through.
 * @param {QuitCleanupInput} input
 * @returns {() => void} removes every listener it added
 */
export function installQuitCleanup({
    session,
    app,
    signalTarget,
    signals = DEFAULT_QUIT_SIGNALS,
    onError = logCleanupError,
    confirmQuit = confirmWithoutAsking,
}) {
    const cleanup = new QuitCleanup({ session, app, onError, confirmQuit });
    const handleBeforeQuit = (/** @type {{ preventDefault(): void }} */ event) => cleanup.handleBeforeQuit(event);
    const handleSignal = () => cleanup.handleSignal();
    const requestQuit = () => app.quit();

    app.on('before-quit', handleBeforeQuit);
    app.on('window-all-closed', requestQuit);
    for (const signal of signals) {
        signalTarget?.on(signal, handleSignal);
    }

    return () => {
        app.removeListener('before-quit', handleBeforeQuit);
        app.removeListener('window-all-closed', requestQuit);
        for (const signal of signals) {
            signalTarget?.removeListener(signal, handleSignal);
        }
    };
}
