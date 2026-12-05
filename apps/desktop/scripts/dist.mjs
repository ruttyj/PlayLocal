// `npm run dist [-- <electron-builder args>]` (in apps/desktop, or `npm run desktop:dist` at the
// root): packages the launcher for the OS it runs on.
//   1. builds the web client (apps/web/dist) and the launcher page (vite build)
//   2. fetches the pinned cloudflared for every target the installer ships
//   3. stages the server, its @play packages and the web client (scripts/stage.mjs), with
//      better-sqlite3 rebuilt for Electron on this machine's arch
//   4. runs electron-builder (electron-builder.yml), never publishing
//
// Examples:
//   npm run dist                       the installer for this OS (NSIS x64 on Windows) in out/
//   npm run dist -- --dir              an unpacked build in out/*-unpacked, no installer
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { fetchCloudflared, fetchCloudflaredLicense } from './fetch-cloudflared.mjs';

const DESKTOP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Which cloudflared builds each installer bundles. The staged better-sqlite3 is built for this
// machine's arch only, so a Mac build is for that arch too.
const CLOUDFLARED_TARGETS = {
    win32: () => ['win32-x64'],
    darwin: (arch) => [`darwin-${arch}`],
    linux: () => ['linux-x64'],
};

/**
 * @param {string} platform  process.platform of the build machine
 * @param {string} arch      process.arch of the build machine
 * @returns {string[]} fetch-cloudflared targets, e.g. ['win32-x64']
 */
export function cloudflaredTargetsFor(platform, arch) {
    if (!Object.hasOwn(CLOUDFLARED_TARGETS, platform)) {
        throw new Error(`Packaging on "${platform}" is not supported (win32, darwin or linux).`);
    }
    return CLOUDFLARED_TARGETS[platform](arch);
}

/**
 * Runs an npm script or binary in apps/desktop. shell: true because npm and npx are .cmd shims
 * on Windows.
 * @param {string} command
 * @param {string[]} args
 */
function run(command, args) {
    execFileSync(command, args, { cwd: DESKTOP_ROOT, stdio: 'inherit', shell: true });
}

async function main() {
    const builderArgs = process.argv.slice(2);

    // The web client first: staging copies apps/web/dist, which would otherwise be whatever was
    // built last (or missing), so the installer could ship a stale game page.
    run('npm', ['run', 'build:web']);
    run('npm', ['run', 'build']);
    for (const target of cloudflaredTargetsFor(process.platform, process.arch)) {
        await fetchCloudflared(target);
    }
    await fetchCloudflaredLicense();
    run('npm', ['run', 'stage']);
    run('npx', ['electron-builder', '--config', 'electron-builder.yml', '--publish', 'never', ...builderArgs]);
}

const isRunDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isRunDirectly) {
    main().catch((error) => {
        console.error(error);
        process.exitCode = 1;
    });
}
