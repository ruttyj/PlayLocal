import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
    collectPlayPackages,
    listWorkspacePackages,
    pinThirdPartyDependencies,
} from '../scripts/stage.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

function workspace(entries) {
    const packages = new Map();
    for (const [name, dependencies] of Object.entries(entries)) {
        packages.set(name, { dir: `/repo/${name}`, manifest: { name, dependencies } });
    }
    return packages;
}

test('collectPlayPackages follows @play dependencies through each other', () => {
    const packages = workspace({
        '@play/core': {},
        '@play/protocol': {},
        '@play/game-a': { '@play/core': '*' },
        '@play/unused': {},
    });
    const server = { dependencies: { '@play/game-a': '*', '@play/protocol': '*', express: '^5.0.0' } };

    assert.deepEqual(collectPlayPackages(server, packages), ['@play/core', '@play/game-a', '@play/protocol']);
});

test('collectPlayPackages refuses a @play package the workspace does not have', () => {
    const server = { dependencies: { '@play/missing': '*' } };

    assert.throws(() => collectPlayPackages(server, workspace({})), /@play\/missing is not a workspace package/);
});

test('pinThirdPartyDependencies pins registry packages to the locked versions', () => {
    const lockfile = {
        packages: {
            'node_modules/express': { version: '5.3.1' },
            'node_modules/ws': { version: '8.23.1' },
        },
    };
    const manifests = [
        { dependencies: { express: '^5.3.0', '@play/core': '*' } },
        { dependencies: { ws: '^8.0.0' } },
    ];

    assert.deepEqual(pinThirdPartyDependencies(manifests, lockfile), { express: '5.3.1', ws: '8.23.1' });
});

test('pinThirdPartyDependencies refuses a dependency the lockfile lacks', () => {
    assert.throws(
        () => pinThirdPartyDependencies([{ dependencies: { leftpad: '1.0.0' } }], { packages: {} }),
        /leftpad is not in the root package-lock.json/,
    );
});

test('the real server needs only workspace packages and locked registry packages', () => {
    const serverManifest = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'apps', 'server', 'package.json'), 'utf8'));
    const lockfile = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package-lock.json'), 'utf8'));
    const packages = listWorkspacePackages(REPO_ROOT);

    const playPackages = collectPlayPackages(serverManifest, packages);
    const manifests = [serverManifest, ...playPackages.map((name) => packages.get(name).manifest)];
    const pinned = pinThirdPartyDependencies(manifests, lockfile);

    assert.ok(playPackages.includes('@play/core'));
    assert.ok(playPackages.includes('@play/protocol'));
    assert.equal(pinned['better-sqlite3'], '12.8.0');
});
