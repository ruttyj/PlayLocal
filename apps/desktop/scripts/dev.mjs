// `npm run dev` (from the repo root): the launcher with live reload. Starts two Vite dev servers
// (the players' web client and the launcher's own page) and then Electron in dev mode; see
// src/main/devMode.js for how they fit together. Quitting the launcher, or Ctrl+C, stops it all.
//
// While hosting, anyone with the tunnel's link can also read the web client's source, because
// Vite serves it unbundled. What it may serve is limited in apps/web/vite.config.js.
//
// Extra arguments go to Electron: npm run dev -- --remote-debugging-port=9333
import { execFileSync, spawn } from 'node:child_process';
import path from 'node:path';
import { createRequire } from 'node:module';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { pickDistinctPorts, PREFERRED_PORT } from '../src/main/portPicker.js';

const require = createRequire(import.meta.url);
const DESKTOP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WEB_ROOT = path.resolve(DESKTOP_ROOT, '..', 'web');
const VITE_CLI = path.join(path.dirname(require.resolve('vite/package.json')), 'bin', 'vite.js');

const PREFERRED_CLIENT_PORT = 5173;
const PREFERRED_LAUNCHER_PAGE_PORT = 5174;
const VITE_START_TIMEOUT_MS = 30_000;

const children = [];
let isStopping = false;

// --- Processes -----------------------------------------------------------------------------

/** Ends a child with everything it started (Electron's server and tunnel). */
function killTree(child) {
    if (child.exitCode !== null || child.pid === undefined) {
        return;
    }
    if (process.platform !== 'win32') {
        // Electron stops its own children on SIGTERM.
        child.kill('SIGTERM');
        return;
    }
    try {
        execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } catch {
        // Already gone.
    }
}

function stopAll(exitCode) {
    if (isStopping) {
        return;
    }
    isStopping = true;
    // Newest first: Electron before the dev servers it uses.
    for (const child of children.toReversed()) {
        killTree(child);
    }
    process.exitCode = exitCode;
}

/** Starts a child whose exit ends the whole dev session. */
function startChild(name, command, args, options) {
    const child = spawn(command, args, { stdio: 'inherit', ...options });
    children.push(child);
    child.on('error', (error) => {
        console.error(`[dev] ${name} could not start: ${error.message}`);
        stopAll(1);
    });
    child.on('exit', (code) => {
        if (!isStopping) {
            console.log(`[dev] ${name} ended, stopping`);
        }
        stopAll(code ?? 0);
    });
    return child;
}

/** Waits until a Vite server answers. Resolves false when the session is stopping instead. */
async function waitForPage(url) {
    const deadline = Date.now() + VITE_START_TIMEOUT_MS;
    while (!isStopping) {
        try {
            const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
            if (response.ok) {
                return true;
            }
        } catch {
            // Not listening yet.
        }
        if (Date.now() > deadline) {
            throw new Error(`${url} did not answer`);
        }
        await delay(200);
    }
    return false;
}

// --- Start ---------------------------------------------------------------------------------

async function main() {
    execFileSync(process.execPath, [path.join(DESKTOP_ROOT, 'scripts', 'fetch-cloudflared.mjs')], { stdio: 'inherit' });

    const [serverPort, clientPort, launcherPagePort] = await pickDistinctPorts([
        PREFERRED_PORT,
        PREFERRED_CLIENT_PORT,
        PREFERRED_LAUNCHER_PAGE_PORT,
    ]);
    const launcherPageUrl = `http://localhost:${launcherPagePort}`;

    // Loopback only, like the game server: other devices come in through the tunnel.
    startChild('The web client', process.execPath, [VITE_CLI, '--host', '127.0.0.1', '--port', String(clientPort), '--strictPort'], {
        cwd: WEB_ROOT,
        env: { ...process.env, PLAY_SERVER_URL: `http://127.0.0.1:${serverPort}`, PLAY_DEV_TUNNEL: '1' },
    });
    startChild('The launcher page', process.execPath, [VITE_CLI], {
        cwd: DESKTOP_ROOT,
        env: { ...process.env, PLAY_LAUNCHER_PAGE_PORT: String(launcherPagePort) },
    });

    const isReady = (await waitForPage(`http://127.0.0.1:${clientPort}/`)) && (await waitForPage(launcherPageUrl));
    if (!isReady) {
        return;
    }

    const electronEnv = {
        ...process.env,
        PLAY_LAUNCHER_RENDERER_URL: launcherPageUrl,
        PLAY_DEV_SERVER_PORT: String(serverPort),
        PLAY_DEV_CLIENT_PORT: String(clientPort),
        PLAY_DEV_NODE: process.execPath,
    };
    // Set in some editors' terminals; it would make Electron run as plain Node.
    delete electronEnv.ELECTRON_RUN_AS_NODE;
    startChild('The launcher', require('electron'), ['.', ...process.argv.slice(2)], { cwd: DESKTOP_ROOT, env: electronEnv });
    console.log('[dev] Press "Start hosting" in the launcher. Edits to the client, the games and the server go live for everyone.');
    console.log('[dev] While hosting, anyone with the link can read the web client\'s source.');
}

process.on('SIGINT', () => stopAll(0));
process.on('SIGTERM', () => stopAll(0));

main().catch((error) => {
    console.error(`[dev] ${error.message}`);
    stopAll(1);
});
