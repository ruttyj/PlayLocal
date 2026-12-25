// `npm run dev` (scripts/dev.mjs): the launcher from source, with live reload for every player.
//
//   phone -> tunnel ──┐
//   host's own seat ──┴─> Vite (web client, hot reload) ── /api ──> game server
//
// The tunnel and the host's seat go to Vite, not the game server, so an edit to the web client
// reaches every open page. The game server runs on the system's Node straight from apps/server,
// so nothing is staged, and restarts when its code or a game's rules change; clients reconnect by
// themselves and matches are rebuilt from their saved command log.
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { PassThrough } from 'node:stream';

// Editors write a file more than once per save, and a save-all touches several.
const RESTART_DELAY_MS = 250;
// What the server runs from, relative to the repo root.
const SERVER_CODE_FOLDERS = ['apps/server/src', 'packages/core', 'packages/protocol', 'games'];
const CODE_FILE = /\.(js|mjs|cjs|json)$/;
const IGNORED_FOLDERS = new Set(['node_modules', 'test', 'tests']);
// The server's first log line once it accepts requests (apps/server/src/index.js).
const LISTENING_LINE = 'Play server listening';

/**
 * @typedef {object} DevMode
 * @property {number} serverPort  the port the game server must use, which Vite proxies /api to
 * @property {number} clientPort  Vite's port, where players and the host's seat go
 * @property {string} nodePath    the system's Node, whose ABI the repo's better-sqlite3 is built for
 * @property {{ serverRoot: string, entryPath: string, staticDir: string }} serverPaths
 * @property {string[]} watchFolders
 */

/**
 * The dev settings scripts/dev.mjs passes in the environment, or null for a normal run. A packaged
 * launcher never runs in dev mode, whatever its environment says.
 * @param {{ env: Record<string, string | undefined>, isPackaged: boolean, desktopRoot: string }} input
 * @returns {DevMode | null}
 */
export function readDevMode({ env, isPackaged, desktopRoot }) {
    const serverPort = Number(env.PLAY_DEV_SERVER_PORT);
    const clientPort = Number(env.PLAY_DEV_CLIENT_PORT);
    const nodePath = env.PLAY_DEV_NODE;
    if (isPackaged || !serverPort || !clientPort || !nodePath) {
        return null;
    }

    const repoRoot = path.resolve(desktopRoot, '..', '..');
    const serverRoot = path.join(repoRoot, 'apps', 'server');
    return {
        serverPort,
        clientPort,
        nodePath,
        serverPaths: {
            serverRoot,
            entryPath: path.join(serverRoot, 'src', 'index.js'),
            // Deliberately missing: Vite serves the client, and an old build would only confuse.
            staticDir: path.join(desktopRoot, 'build', 'no-web-client-in-dev'),
        },
        watchFolders: SERVER_CODE_FOLDERS.map((folder) => path.join(repoRoot, folder)),
    };
}

// --- Watching ------------------------------------------------------------------------------

/**
 * Whether a file (relative to its watched folder) is code the server runs.
 * @param {string} fileName
 */
export function isServerCode(fileName) {
    const folders = fileName.split(/[\\/]/).slice(0, -1);
    const isIgnored = folders.some((folder) => IGNORED_FOLDERS.has(folder));
    return !isIgnored && CODE_FILE.test(fileName);
}

/**
 * Returns hasChanged(filePath): whether a file was written (or deleted) since this was made or
 * since it was last asked about. Windows also reports a file that was only read, which starting
 * the server does to all of them.
 */
export function createChangeCheck(startedAt = Date.now()) {
    const lastSeen = new Map();
    return (filePath) => {
        const stats = fs.statSync(filePath, { throwIfNoEntry: false });
        if (!stats) {
            return true;
        }
        const previous = lastSeen.get(filePath) ?? startedAt;
        lastSeen.set(filePath, stats.mtimeMs);
        return stats.mtimeMs > previous;
    };
}

/**
 * Calls onChange when code in any of `folders` changes. Returns the function that stops watching.
 * @param {string[]} folders
 * @param {() => void} onChange
 */
function watchCode(folders, onChange) {
    const hasChanged = createChangeCheck();
    const watchers = folders.map((folder) => {
        return fs.watch(folder, { recursive: true }, (_event, fileName) => {
            const isChange = fileName === null
                || (isServerCode(fileName) && hasChanged(path.join(folder, fileName)));
            if (isChange) {
                onChange();
            }
        });
    });
    return () => {
        for (const watcher of watchers) {
            watcher.close();
        }
    };
}

// --- The restarting server -----------------------------------------------------------------

/**
 * One "server process" to serverProcess.js that is really a series of them: a code change
 * replaces the Node process inside without the launcher seeing an exit. A process that dies by
 * itself (a syntax error, usually) is reported in the log and the next change starts a new one.
 */
class RestartingChild extends EventEmitter {
    stdout = new PassThrough();
    stderr = new PassThrough();
    #startProcess;
    #process = null;
    #restartTimer = null;
    #stopWatching;
    #isKilled = false;

    /**
     * @param {{ startProcess: () => import('node:child_process').ChildProcess,
     *   watch: (onChange: () => void) => () => void }} input
     */
    constructor({ startProcess, watch }) {
        super();
        this.#startProcess = startProcess;
        this.#start();
        this.#stopWatching = watch(() => this.#scheduleRestart());
    }

    get pid() {
        return this.#process?.pid;
    }

    /** Ends it for good; 'exit' follows once the process is gone. */
    kill() {
        this.#isKilled = true;
        clearTimeout(this.#restartTimer);
        this.#stopWatching();
        if (this.#process === null) {
            setImmediate(() => this.emit('exit', 0));
            return true;
        }
        return this.#process.kill();
    }

    #start() {
        const started = this.#startProcess();
        this.#process = started;
        started.stdout.pipe(this.stdout, { end: false });
        started.stderr.pipe(this.stderr, { end: false });
        started.once('error', (error) => this.#handleEnd(started, error.message));
        started.once('exit', (code) => this.#handleEnd(started, `exit code ${code}`, code));
    }

    #scheduleRestart() {
        clearTimeout(this.#restartTimer);
        this.#restartTimer = setTimeout(() => this.#restart(), RESTART_DELAY_MS);
    }

    // The new process needs the old one's port, so it starts only after the old one has exited.
    #restart() {
        const running = this.#process;
        this.stdout.write('[dev] Server code changed, restarting\n');
        if (running === null) {
            this.#start();
            return;
        }
        this.#process = null;
        running.once('exit', () => {
            if (this.#isKilled) {
                this.emit('exit', 0);
                return;
            }
            this.#start();
        });
        running.kill();
    }

    #handleEnd(ended, reason, code = 1) {
        // Replaced by a restart, which starts the next one itself.
        if (this.#process !== ended) {
            return;
        }
        this.#process = null;
        if (this.#isKilled) {
            this.emit('exit', code ?? 0);
            return;
        }
        this.stderr.write(`[dev] The server stopped (${reason}). It starts again when its code changes.\n`);
    }
}

/**
 * A fork() for serverProcess.js that runs the server on the system's Node and restarts it when
 * its code changes.
 * @param {DevMode} devMode
 * @param {{ spawnProcess?: typeof spawn, watch?: typeof watchCode }} [dependencies]  fakes in tests
 */
export function createDevFork(devMode, { spawnProcess = spawn, watch = watchCode } = {}) {
    return (modulePath, args, { env, cwd }) => {
        return new RestartingChild({
            startProcess: () => spawnProcess(devMode.nodePath, [modulePath, ...args], {
                env,
                cwd,
                stdio: ['ignore', 'pipe', 'pipe'],
                windowsHide: true,
            }),
            watch: (onChange) => watch(devMode.watchFolders, onChange),
        });
    };
}

/**
 * Tells a restarted server the tunnel's URL again: it is only kept in memory, and invite links
 * need it. (The first start is told by the session itself, once the tunnel is up.)
 * @param {{ on(event: 'log', listener: (entry: { source: string, line: string }) => void): unknown,
 *   getState(): { url: string | null } }} session
 * @param {(publicUrl: string) => Promise<void>} report
 */
export function reportUrlAfterRestart(session, report) {
    session.on('log', ({ source, line }) => {
        const { url } = session.getState();
        if (source !== 'server' || !line.startsWith(LISTENING_LINE) || url === null) {
            return;
        }
        report(url).catch((error) => console.warn(`[dev] Telling the server its URL failed: ${error.message}`));
    });
}
