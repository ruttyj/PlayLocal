// The real Play server (apps/server/src/index.js) as a child process, for one test: its own
// port and temp DATA_DIR, the e2e web build as STATIC_DIR and a fixed host token, so it can be
// killed and started again on the same data, as a crash and restart would.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { SERVER_ENTRY, WEB_DIST } from './paths.js';

const START_TIMEOUT_MS = 20_000;
const HEALTH_POLL_MS = 100;
// Far above anything a test sends, so autoplay never trips the per-socket limit.
const REALTIME_RATE_LIMIT = '10000';

/** A port nothing listens on right now (asked of the OS, then released). */
function findFreePort() {
    return new Promise((resolve, reject) => {
        const probe = net.createServer();
        probe.once('error', reject);
        probe.listen(0, '127.0.0.1', () => {
            const { port } = probe.address();
            probe.close(() => resolve(port));
        });
    });
}

function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

async function isHealthy(url) {
    try {
        const response = await fetch(url);
        return response.ok;
    } catch {
        return false;
    }
}

export class PlayServer {
    #child = null;
    #log = [];

    constructor({ port, dataDir, hostToken }) {
        this.port = port;
        this.dataDir = dataDir;
        this.hostToken = hostToken;
        this.origin = `http://localhost:${port}`;
    }

    /** A server on a free port with a fresh temp DATA_DIR; call start() next. */
    static async create() {
        const port = await findFreePort();
        const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'play-e2e-'));
        const hostToken = crypto.randomBytes(24).toString('base64url');
        return new PlayServer({ port, dataDir, hostToken });
    }

    /** The link the launcher opens for the host: their seat, signed in as server host. */
    get hostLink() {
        return `${this.origin}/?hostToken=${this.hostToken}`;
    }

    /** What the server printed, for a failing test's report. */
    get log() {
        return this.#log.join('');
    }

    async start() {
        const env = {
            ...process.env,
            PORT: String(this.port),
            DATA_DIR: this.dataDir,
            STATIC_DIR: WEB_DIST,
            HOST_TOKEN: this.hostToken,
            REALTIME_RATE_LIMIT,
            STALE_ROOM_HOURS: '0',
            // Voice chat between local browsers needs no STUN server; keep tests off the internet.
            VOICE_STUN_URLS: 'none',
        };
        this.#child = spawn(process.execPath, [SERVER_ENTRY], { env, stdio: ['ignore', 'pipe', 'pipe'] });
        this.#child.stdout.on('data', (chunk) => this.#log.push(chunk.toString()));
        this.#child.stderr.on('data', (chunk) => this.#log.push(chunk.toString()));

        await this.#waitUntilHealthy();
    }

    /** Ends the process at once, without a clean shutdown (TerminateProcess on Windows). */
    async kill() {
        const child = this.#child;
        if (!child || child.exitCode !== null) {
            return;
        }

        const exited = new Promise((resolve) => child.once('exit', resolve));
        child.kill('SIGKILL');
        await exited;
        this.#child = null;
    }

    async restart() {
        await this.kill();
        await this.start();
    }

    /** Stops the server and deletes its data. */
    async dispose() {
        await this.kill();
        // Windows can hold the database file for a moment after the process ends.
        fs.rmSync(this.dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }

    /** PUT /api/host/public-url as the launcher does once its tunnel is up. */
    async setPublicUrl(publicUrl) {
        const response = await fetch(`${this.origin}/api/host/public-url`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.hostToken}` },
            body: JSON.stringify({ publicUrl }),
        });
        if (!response.ok) {
            throw new Error(`PUT /api/host/public-url answered ${response.status}: ${await response.text()}`);
        }
        return response.json();
    }

    async #waitUntilHealthy() {
        const healthUrl = `${this.origin}/api/health`;
        const deadline = Date.now() + START_TIMEOUT_MS;
        while (Date.now() < deadline) {
            if (this.#child.exitCode !== null) {
                throw new Error(`The server exited with ${this.#child.exitCode}:\n${this.log}`);
            }
            if (await isHealthy(healthUrl)) {
                return;
            }
            await delay(HEALTH_POLL_MS);
        }
        throw new Error(`The server did not answer ${healthUrl} within ${START_TIMEOUT_MS} ms:\n${this.log}`);
    }
}
