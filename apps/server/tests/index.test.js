import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeDataDir, removeDataDir } from './support/serviceFixture.js';

// The real entry point, started the way `npm start` does, with no HOST set.

const SERVER_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Starts src/index.js with `env` and resolves with { child, address, port } once it listens. */
function startEntryPoint(env) {
    const child = spawn(process.execPath, ['src/index.js'], {
        cwd: SERVER_ROOT,
        env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ...env },
        stdio: ['ignore', 'pipe', 'pipe'],
    });

    return new Promise((resolve, reject) => {
        let output = '';
        const timer = setTimeout(() => reject(new Error(`The server never said it was listening:\n${output}`)), 10000);
        child.stdout.on('data', (chunk) => {
            output += chunk;
            // e.g. "Play server listening on 127.0.0.1 port 51234"
            const match = /listening on (\S+) port (\d+)/.exec(output);
            if (match) {
                clearTimeout(timer);
                resolve({ child, address: match[1], port: Number(match[2]) });
            }
        });
        child.stderr.on('data', (chunk) => {
            output += chunk;
        });
        child.once('exit', (code) => reject(new Error(`The server exited with ${code}:\n${output}`)));
    });
}

describe('the server entry point', () => {
    const dataDir = makeDataDir();
    let child = null;
    after(async () => {
        if (child && child.exitCode === null) {
            const exited = once(child, 'exit');
            child.kill();
            await exited;
        }
        removeDataDir(dataDir);
    });

    // Only this PC (the host's seat, the launcher, cloudflared) may reach it; not the LAN.
    it('listens on 127.0.0.1 unless HOST says otherwise', async () => {
        const started = await startEntryPoint({
            PORT: '0',
            DATA_DIR: dataDir,
            SESSION_SECRET: 'entry-point-test-secret',
            HOST_TOKEN: 'entry-point-test-token-0123',
        });
        child = started.child;

        assert.equal(started.address, '127.0.0.1');
        const health = await fetch(`http://127.0.0.1:${started.port}/api/health`);
        assert.equal(health.status, 200);
    });
});
