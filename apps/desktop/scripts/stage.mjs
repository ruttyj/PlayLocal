// Stages what the launcher runs into apps/desktop/build:
//   build/server  apps/server/src plus its production node_modules, with better-sqlite3 rebuilt
//                 for Electron and the @play/* workspace packages it needs copied into
//                 node_modules/@play (real folders: no workspace links to follow)
//   build/web     the built web client (apps/web/dist), or an empty folder until it's built;
//                 `npm run desktop` and `npm run dist` build it first (build:web)
//
// A copy, not links: a utility process given the repo's live apps/server resolves better-sqlite3
// from the root node_modules, which must stay on the system Node ABI for the server tests. Only
// the staged copy is rebuilt for Electron.
//
// Usage: npm run stage (in apps/desktop)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const DESKTOP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = path.resolve(DESKTOP_ROOT, '..', '..');
const BUILD_ROOT = path.join(DESKTOP_ROOT, 'build');

const SERVER_SOURCE = path.join(REPO_ROOT, 'apps', 'server');
const WEB_DIST = path.join(REPO_ROOT, 'apps', 'web', 'dist');
const STAGED_SERVER = path.join(BUILD_ROOT, 'server');
const STAGED_WEB = path.join(BUILD_ROOT, 'web');
// Where the workspace packages the server may import live.
const WORKSPACE_FOLDERS = ['packages', 'games'];
const PLAY_SCOPE = '@play/';

// --- Workspace packages --------------------------------------------------------------------

/**
 * Every workspace package under packages/ and games/, by name.
 * @param {string} repoRoot
 * @returns {Map<string, { dir: string, manifest: any }>}
 */
export function listWorkspacePackages(repoRoot) {
    const packages = new Map();
    for (const folder of WORKSPACE_FOLDERS) {
        const folderPath = path.join(repoRoot, folder);
        for (const entry of fs.readdirSync(folderPath, { withFileTypes: true })) {
            const manifestPath = path.join(folderPath, entry.name, 'package.json');
            if (!entry.isDirectory() || !fs.existsSync(manifestPath)) {
                continue;
            }
            const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
            packages.set(manifest.name, { dir: path.join(folderPath, entry.name), manifest });
        }
    }
    return packages;
}

/** @param {string} name */
function isPlayPackage(name) {
    return name.startsWith(PLAY_SCOPE);
}

/**
 * The @play packages `manifest` needs, directly or through each other, e.g. the server ->
 * @play/game-playdeal -> @play/core. Throws for one that isn't in the workspace.
 * @param {any} manifest
 * @param {Map<string, { manifest: any }>} workspacePackages
 * @returns {string[]} names, sorted
 */
export function collectPlayPackages(manifest, workspacePackages) {
    const needed = new Set();
    const toVisit = Object.keys(manifest.dependencies ?? {}).filter(isPlayPackage);

    while (toVisit.length > 0) {
        const name = toVisit.pop();
        if (needed.has(name)) {
            continue;
        }
        const workspacePackage = workspacePackages.get(name);
        if (!workspacePackage) {
            throw new Error(`${name} is not a workspace package under ${WORKSPACE_FOLDERS.join(' or ')}`);
        }

        needed.add(name);
        for (const dependency of Object.keys(workspacePackage.manifest.dependencies ?? {})) {
            if (isPlayPackage(dependency)) {
                toVisit.push(dependency);
            }
        }
    }
    return [...needed].sort();
}

/**
 * The registry dependencies of the given manifests, each pinned to the version the root
 * package-lock.json installed, so the staged server runs what the tests ran.
 * @param {any[]} manifests
 * @param {any} lockfile  the root package-lock.json
 * @returns {Record<string, string>}
 */
export function pinThirdPartyDependencies(manifests, lockfile) {
    /** @type {Record<string, string>} */
    const pinned = {};
    for (const manifest of manifests) {
        for (const name of Object.keys(manifest.dependencies ?? {})) {
            if (isPlayPackage(name)) {
                continue;
            }
            const locked = lockfile.packages?.[`node_modules/${name}`];
            if (!locked?.version) {
                throw new Error(`${name} is not in the root package-lock.json. Run npm install at the repo root.`);
            }
            pinned[name] = locked.version;
        }
    }
    return pinned;
}

// --- Staging steps -------------------------------------------------------------------------

/** Replaces `target` with a fresh copy of `source`. */
function copyFresh(source, target) {
    fs.rmSync(target, { recursive: true, force: true });
    fs.cpSync(source, target, { recursive: true });
}

/**
 * Writes the staged server's package.json: the server's own, with only the registry
 * dependencies (npm can't install the @play ones, which are copied in afterwards).
 * @param {any} serverManifest
 * @param {Record<string, string>} thirdParty
 */
function writeStagedManifest(serverManifest, thirdParty) {
    const staged = {
        name: serverManifest.name,
        version: serverManifest.version,
        private: true,
        type: serverManifest.type,
        main: serverManifest.main,
        dependencies: thirdParty,
    };
    fs.writeFileSync(path.join(STAGED_SERVER, 'package.json'), `${JSON.stringify(staged, null, 2)}\n`);
}

function installThirdParty() {
    // shell: true because npm is a .cmd shim on Windows.
    execFileSync('npm', ['install', '--omit=dev', '--no-package-lock', '--no-audit', '--no-fund', '--workspaces=false'], {
        cwd: STAGED_SERVER,
        stdio: 'inherit',
        shell: true,
    });
}

/**
 * Copies a workspace package's manifest and src/ (not its tests) into node_modules/@play.
 * @param {string} name
 * @param {{ dir: string }} workspacePackage
 */
function copyPlayPackage(name, workspacePackage) {
    const target = path.join(STAGED_SERVER, 'node_modules', ...name.split('/'));
    fs.rmSync(target, { recursive: true, force: true });
    fs.mkdirSync(target, { recursive: true });
    fs.copyFileSync(path.join(workspacePackage.dir, 'package.json'), path.join(target, 'package.json'));
    fs.cpSync(path.join(workspacePackage.dir, 'src'), path.join(target, 'src'), { recursive: true });
}

/**
 * The engine electron-builder's install-app-deps uses. better-sqlite3 downloads its matching
 * electron-v<abi> prebuild, and compiles only when none exists (which needs a C++ toolchain).
 * @param {string} electronVersion
 */
async function rebuildForElectron(electronVersion) {
    const { rebuild } = await import('@electron/rebuild');
    await rebuild({
        buildPath: STAGED_SERVER,
        electronVersion,
        arch: process.arch,
        onlyModules: ['better-sqlite3'],
        force: true,
    });
}

/** The web client is optional: without it the server serves only its API. */
function stageWebClient() {
    if (fs.existsSync(path.join(WEB_DIST, 'index.html'))) {
        copyFresh(WEB_DIST, STAGED_WEB);
        return;
    }

    fs.rmSync(STAGED_WEB, { recursive: true, force: true });
    fs.mkdirSync(STAGED_WEB, { recursive: true });
    console.warn(`No web client at ${WEB_DIST}; staging an empty build/web (the server will serve only its API).`);
}

async function main() {
    const electronVersion = require('electron/package.json').version;
    const serverManifest = JSON.parse(fs.readFileSync(path.join(SERVER_SOURCE, 'package.json'), 'utf8'));
    const lockfile = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package-lock.json'), 'utf8'));
    const workspacePackages = listWorkspacePackages(REPO_ROOT);

    const playPackages = collectPlayPackages(serverManifest, workspacePackages);
    const manifests = [serverManifest];
    for (const name of playPackages) {
        manifests.push(workspacePackages.get(name).manifest);
    }
    const thirdParty = pinThirdPartyDependencies(manifests, lockfile);

    fs.rmSync(STAGED_SERVER, { recursive: true, force: true });
    fs.mkdirSync(STAGED_SERVER, { recursive: true });
    fs.cpSync(path.join(SERVER_SOURCE, 'src'), path.join(STAGED_SERVER, 'src'), { recursive: true });
    writeStagedManifest(serverManifest, thirdParty);
    installThirdParty();
    for (const name of playPackages) {
        copyPlayPackage(name, workspacePackages.get(name));
    }
    await rebuildForElectron(electronVersion);
    stageWebClient();

    console.log(`Staged the server (${playPackages.join(', ')}) for Electron ${electronVersion} in ${BUILD_ROOT}`);
}

const isRunDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isRunDirectly) {
    main().catch((error) => {
        console.error(error);
        process.exitCode = 1;
    });
}
