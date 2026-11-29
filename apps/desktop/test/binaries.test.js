import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

import { resolveCloudflaredPath, resolveServerPaths } from '../src/main/binaries.js';

const RESOURCES = path.join('C:', 'Program Files', 'Play', 'resources');
const REPO_ROOT = path.join('C:', 'repo');
const DESKTOP_ROOT = path.join(REPO_ROOT, 'apps', 'desktop');

// --- cloudflared ---

test('a packaged Windows build runs cloudflared.exe from the resources folder', () => {
    const binaryPath = resolveCloudflaredPath({
        isPackaged: true,
        resourcesPath: RESOURCES,
        desktopRoot: DESKTOP_ROOT,
        platform: 'win32',
        arch: 'x64',
    });

    assert.equal(binaryPath, path.join(RESOURCES, 'cloudflared', 'win32-x64', 'cloudflared.exe'));
});

test('a packaged macOS build runs the extension-less binary for its arch', () => {
    const binaryPath = resolveCloudflaredPath({
        isPackaged: true,
        resourcesPath: RESOURCES,
        desktopRoot: DESKTOP_ROOT,
        platform: 'darwin',
        arch: 'arm64',
    });

    assert.equal(binaryPath, path.join(RESOURCES, 'cloudflared', 'darwin-arm64', 'cloudflared'));
});

test('running from source uses the fetched binary under apps/desktop/resources', () => {
    const binaryPath = resolveCloudflaredPath({
        isPackaged: false,
        resourcesPath: RESOURCES,
        desktopRoot: DESKTOP_ROOT,
        platform: 'linux',
        arch: 'x64',
    });

    assert.equal(binaryPath, path.join(DESKTOP_ROOT, 'resources', 'cloudflared', 'linux-x64', 'cloudflared'));
});

// --- Server and web client ---

test('a packaged build forks the server and serves the web client from the resources folder', () => {
    const paths = resolveServerPaths({ isPackaged: true, resourcesPath: RESOURCES, desktopRoot: DESKTOP_ROOT });

    assert.deepEqual(paths, {
        serverRoot: path.join(RESOURCES, 'server'),
        entryPath: path.join(RESOURCES, 'server', 'src', 'index.js'),
        staticDir: path.join(RESOURCES, 'web'),
    });
});

test('running from source forks the staged server and serves apps/web/dist', () => {
    const paths = resolveServerPaths({ isPackaged: false, resourcesPath: RESOURCES, desktopRoot: DESKTOP_ROOT });

    assert.deepEqual(paths, {
        serverRoot: path.join(DESKTOP_ROOT, 'build', 'server'),
        entryPath: path.join(DESKTOP_ROOT, 'build', 'server', 'src', 'index.js'),
        staticDir: path.join(REPO_ROOT, 'apps', 'web', 'dist'),
    });
});
