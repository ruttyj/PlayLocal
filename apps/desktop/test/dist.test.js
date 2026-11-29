import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { cloudflaredTargetsFor } from '../scripts/dist.mjs';
import { TARGETS } from '../scripts/fetch-cloudflared.mjs';

test('each installer bundles the cloudflared for its platform', () => {
    assert.deepEqual(cloudflaredTargetsFor('win32', 'x64'), ['win32-x64']);
    assert.deepEqual(cloudflaredTargetsFor('darwin', 'arm64'), ['darwin-arm64']);
    assert.deepEqual(cloudflaredTargetsFor('linux', 'x64'), ['linux-x64']);
});

test('every bundled cloudflared target is pinned in the fetch script', () => {
    const bundled = [
        ...cloudflaredTargetsFor('win32', 'x64'),
        ...cloudflaredTargetsFor('darwin', 'x64'),
        ...cloudflaredTargetsFor('darwin', 'arm64'),
        ...cloudflaredTargetsFor('linux', 'x64'),
    ];

    for (const target of bundled) {
        assert.ok(Object.hasOwn(TARGETS, target), target);
    }
});

test('packaging on an unsupported platform is refused', () => {
    assert.throws(() => cloudflaredTargetsFor('freebsd', 'x64'), /not supported/);
});

test('the Windows installer is NSIS x64', () => {
    const config = fs.readFileSync(new URL('../electron-builder.yml', import.meta.url), 'utf8');

    assert.match(config, /win:\s+target:\s+- target: nsis\s+arch:\s+- x64/);
});
