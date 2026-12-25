import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';

import { createChangeCheck, createDevFork, isServerCode, readDevMode, reportUrlAfterRestart } from '../src/main/devMode.js';

const DEV_ENV = { PLAY_DEV_SERVER_PORT: '7100', PLAY_DEV_CLIENT_PORT: '5173', PLAY_DEV_NODE: '/usr/bin/node' };
const DESKTOP_ROOT = path.resolve('/repo/apps/desktop');
// Longer than the delay that gathers a save's changes into one restart.
const AFTER_RESTART_MS = 350;

class FakeProcess extends EventEmitter {
    stdout = new PassThrough();
    stderr = new PassThrough();

    constructor(pid) {
        super();
        this.pid = pid;
    }

    kill() {
        setImmediate(() => this.emit('exit', 0));
        return true;
    }
}

/** A dev server with fake processes; change() reports a code change. */
function forkFake() {
    const harness = { processes: [], change: null, isWatching: true, exits: 0 };
    const devMode = readDevMode({ env: DEV_ENV, isPackaged: false, desktopRoot: DESKTOP_ROOT });
    const fork = createDevFork(devMode, {
        spawnProcess: () => {
            const started = new FakeProcess(harness.processes.length + 1);
            harness.processes.push(started);
            return started;
        },
        watch: (_folders, onChange) => {
            harness.change = onChange;
            return () => {
                harness.isWatching = false;
            };
        },
    });
    harness.child = fork('index.js', [], { env: {}, cwd: '.' });
    harness.child.on('exit', () => {
        harness.exits += 1;
    });
    return harness;
}

test('dev mode needs every setting, and never applies to a packaged launcher', () => {
    const devMode = readDevMode({ env: DEV_ENV, isPackaged: false, desktopRoot: DESKTOP_ROOT });
    assert.equal(devMode.serverPort, 7100);
    assert.equal(devMode.clientPort, 5173);
    assert.equal(devMode.serverPaths.entryPath, path.resolve('/repo/apps/server/src/index.js'));

    assert.equal(readDevMode({ env: DEV_ENV, isPackaged: true, desktopRoot: DESKTOP_ROOT }), null);
    assert.equal(readDevMode({ env: {}, isPackaged: false, desktopRoot: DESKTOP_ROOT }), null);
});

test('only code the server runs restarts it', () => {
    assert.equal(isServerCode(path.join('playskip', 'src', 'rules.js')), true);
    assert.equal(isServerCode(path.join('playskip', 'tests', 'rules.test.js')), false);
    assert.equal(isServerCode(path.join('playskip', 'node_modules', 'x', 'index.js')), false);
    assert.equal(isServerCode('README.md'), false);
});

test('a file counts as changed when written or deleted, not when only read', (t) => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'play-dev-'));
    t.after(() => fs.rmSync(folder, { recursive: true }));
    const file = path.join(folder, 'rules.js');
    fs.writeFileSync(file, '');
    const setModified = (seconds) => fs.utimesSync(file, seconds, seconds);

    const hasChanged = createChangeCheck(100_000);
    setModified(50);
    assert.equal(hasChanged(file), false);
    setModified(150);
    assert.equal(hasChanged(file), true);
    assert.equal(hasChanged(file), false);
    assert.equal(hasChanged(path.join(folder, 'deleted.js')), true);
});

test('a burst of changes restarts the server once, without an exit the launcher would see', async () => {
    const harness = forkFake();
    harness.change();
    harness.change();
    await delay(AFTER_RESTART_MS);

    assert.equal(harness.processes.length, 2);
    assert.equal(harness.child.pid, 2);
    assert.equal(harness.exits, 0);
    harness.child.kill();
});

test('a server that crashes waits for the next change', async () => {
    const harness = forkFake();
    harness.processes[0].emit('exit', 1);
    assert.equal(harness.exits, 0);
    assert.match(String(harness.child.stderr.read()), /exit code 1/);

    harness.change();
    await delay(AFTER_RESTART_MS);
    assert.equal(harness.processes.length, 2);
    harness.child.kill();
});

test('kill ends it for good, running or crashed', async () => {
    for (const hasCrashed of [false, true]) {
        const harness = forkFake();
        if (hasCrashed) {
            harness.processes[0].emit('exit', 1);
        }
        harness.change();
        harness.child.kill();
        await delay(AFTER_RESTART_MS);

        assert.equal(harness.exits, 1);
        assert.equal(harness.processes.length, 1);
        assert.equal(harness.isWatching, false);
    }
});

test('a restarted server is told the tunnel URL again', () => {
    const session = new EventEmitter();
    let url = null;
    session.getState = () => ({ url });
    const reported = [];
    reportUrlAfterRestart(session, async (publicUrl) => {
        reported.push(publicUrl);
    });

    const listening = { source: 'server', line: 'Play server listening on 127.0.0.1 port 7100' };
    session.emit('log', listening);
    url = 'https://calm-river-1234.trycloudflare.com';
    session.emit('log', { source: 'server', line: 'Data: somewhere' });
    session.emit('log', listening);
    assert.deepEqual(reported, [url]);
});
