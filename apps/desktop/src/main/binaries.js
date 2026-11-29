// Where the launcher finds the things it runs: the bundled cloudflared binary, the server entry
// and the built web client. Every input is injected so the paths can be tested without Electron.
//
// Packaged: electron-builder's extraResources copies them into process.resourcesPath.
// From source: the server is staged (copied) under apps/desktop/build by scripts/stage.mjs,
// because a utility process cannot load the repo's live apps/server with an Electron-ABI
// better-sqlite3; the web client is served straight from apps/web/dist; and the cloudflared
// binary is fetched into apps/desktop/resources.
import path from 'node:path';

/**
 * @typedef {object} LayoutInput
 * @property {boolean} isPackaged     app.isPackaged
 * @property {string} resourcesPath   process.resourcesPath (used when packaged)
 * @property {string} desktopRoot     the apps/desktop package folder (used from source)
 */

/**
 * Absolute path of the cloudflared binary for this OS and CPU, e.g.
 * `<resources>/cloudflared/win32-x64/cloudflared.exe`.
 * @param {LayoutInput & { platform: string, arch: string }} input
 * @returns {string}
 */
export function resolveCloudflaredPath({ isPackaged, resourcesPath, desktopRoot, platform, arch }) {
    let resourcesRoot = path.join(desktopRoot, 'resources');
    if (isPackaged) {
        resourcesRoot = resourcesPath;
    }

    const fileName = platform === 'win32' ? 'cloudflared.exe' : 'cloudflared';
    return path.join(resourcesRoot, 'cloudflared', `${platform}-${arch}`, fileName);
}

/**
 * Where the server to fork lives and which folder it serves the web client from. The web client
 * may not be built; the server then serves only its API.
 * @param {LayoutInput} input
 * @returns {{ serverRoot: string, entryPath: string, staticDir: string }}
 */
export function resolveServerPaths({ isPackaged, resourcesPath, desktopRoot }) {
    let serverRoot = path.join(desktopRoot, 'build', 'server');
    let staticDir = path.join(desktopRoot, '..', 'web', 'dist');
    if (isPackaged) {
        serverRoot = path.join(resourcesPath, 'server');
        staticDir = path.join(resourcesPath, 'web');
    }

    return {
        serverRoot,
        entryPath: path.join(serverRoot, 'src', 'index.js'),
        staticDir,
    };
}
