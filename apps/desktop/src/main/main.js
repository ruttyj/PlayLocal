// The launcher's Electron entry point: thin glue that builds the real dependencies (Electron
// APIs, child_process, fetch, paths) and hands them to the tested modules. Anything with logic
// belongs in a module beside it.
import {
    app,
    BrowserWindow,
    dialog,
    ipcMain,
    Menu,
    nativeTheme,
    powerMonitor,
    powerSaveBlocker,
    shell,
    utilityProcess,
} from 'electron';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createAppUpdater, inAppInstallSupport } from './appUpdater.js';
import { resolveCloudflaredPath, resolveServerPaths } from './binaries.js';
import { createDevFork, readDevMode, reportUrlAfterRestart } from './devMode.js';
import { reportPublicUrl, requestResumeCode } from './hostApi.js';
import { createHostingSession, installQuitCleanup } from './hostingSession.js';
import { createSenderCheck, registerIpcHandlers } from './ipc.js';
import { createKeepAwake } from './keepAwake.js';
import { isPermissionAllowed } from './pagePermissions.js';
import { pickPort } from './portPicker.js';
import { createRoomWatcher } from './roomWatcher.js';
import { createServerProcess } from './serverProcess.js';
import { createSettingsStore } from './settingsStore.js';
import { createTunnelProcess } from './tunnelProcess.js';
import { waitForPublicUrl } from './tunnelProbe.js';

const APP_NAME = 'Play';
const DESKTOP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PRELOAD_PATH = path.join(DESKTOP_ROOT, 'src', 'preload', 'preload.cjs');
const RENDERER_FILE = path.join(DESKTOP_ROOT, 'dist-renderer', 'index.html');
// Packaged Windows and macOS builds take their icon from the executable; this covers running
// from source and Linux.
const ICON_PATH = path.join(DESKTOP_ROOT, 'build-resources', 'icon.png');
// Running from source with the renderer's Vite dev server, e.g. http://localhost:5174.
const RENDERER_DEV_URL = process.env.PLAY_LAUNCHER_RENDERER_URL;
// Set by `npm run dev`; null in a normal run.
const DEV_MODE = readDevMode({ env: process.env, isPackaged: app.isPackaged, desktopRoot: DESKTOP_ROOT });
// Matches --ink-0 in packages/ui-kit, so the window shows the page's colour, not a white flash,
// while the page loads.
const BACKGROUND_COLOR = '#070a12';

// Shown until the renderer is built (`npm run build` in apps/desktop).
const PLACEHOLDER_HTML = `<!doctype html><meta charset="utf-8"><title>${APP_NAME}</title>
<body style="font-family:sans-serif;padding:24px">
<h2>${APP_NAME}</h2><p>The launcher UI is not built yet. Run <code>npm run build</code> in apps/desktop.</p></body>`;

/** @type {BrowserWindow | null} */
let mainWindow = null;

// --- Hosting -------------------------------------------------------------------------------

/**
 * Adapts Electron's utilityProcess.fork to the fork contract serverProcess expects.
 * @param {string} modulePath
 * @param {string[]} args
 * @param {{ env: Record<string, string | undefined>, cwd: string, stdio: 'pipe' }} options
 */
function forkUtility(modulePath, args, options) {
    return utilityProcess.fork(modulePath, args, {
        env: options.env,
        cwd: options.cwd,
        stdio: options.stdio,
        serviceName: `${APP_NAME} server`,
    });
}

/** Builds the hosting session and everything it runs, from the app's paths and settings. */
function createHosting() {
    const appDataDir = app.getPath('userData');
    const layout = { isPackaged: app.isPackaged, resourcesPath: process.resourcesPath, desktopRoot: DESKTOP_ROOT };
    const serverPaths = DEV_MODE?.serverPaths ?? resolveServerPaths(layout);
    const fork = DEV_MODE ? createDevFork(DEV_MODE) : forkUtility;
    const cloudflaredPath = resolveCloudflaredPath({ ...layout, platform: process.platform, arch: process.arch });

    const settingsStore = createSettingsStore({
        appDataDir,
        defaultDataDir: path.join(appDataDir, 'data'),
        onWarning: (message) => console.warn(`[launcher] ${message}`),
    });
    const keepAwake = createKeepAwake({ powerSaveBlocker, powerMonitor });
    // The last thing the server was told about its URL, repeated when dev mode restarts it.
    let lastReport = null;
    // Settings are read per start, so a port, folder, room code length or voice relay changed in
    // the launcher applies to the next start.
    const session = createHostingSession({
        pickPort: async () => {
            // In dev, Vite already proxies to a port chosen when it started.
            if (DEV_MODE) {
                return DEV_MODE.serverPort;
            }
            return pickPort({ preferredPort: settingsStore.load().preferredPort });
        },
        clientPort: DEV_MODE?.clientPort,
        createServer: ({ port, hostToken }) => createServerProcess({
            fork,
            fetch: globalThis.fetch,
            ...serverPaths,
            dataDir: settingsStore.load().dataDir,
            roomCodeLength: settingsStore.load().roomCodeLength,
            voiceRelay: settingsStore.load().voiceRelay,
            port,
            hostToken,
        }),
        createTunnel: ({ port }) => createTunnelProcess({ spawn, binaryPath: cloudflaredPath, port }),
        createRoomWatcher: ({ port, hostToken }) => createRoomWatcher({ fetch: globalThis.fetch, port, hostToken }),
        reportPublicUrl: (input) => {
            lastReport = input;
            return reportPublicUrl({ fetch: globalThis.fetch, ...input });
        },
        requestResumeCode: (input) => requestResumeCode({ fetch: globalThis.fetch, ...input }),
        waitForPublicUrl,
        keepAwake,
    });
    if (DEV_MODE) {
        reportUrlAfterRestart(session, (publicUrl) => reportPublicUrl({ fetch: globalThis.fetch, ...lastReport, publicUrl }));
    }
    session.on('log', ({ source, line }) => console.log(`[${source}] ${line}`));
    session.on('state', (snapshot) => console.log(`[launcher] ${snapshot.status}`));

    return { session, settingsStore, keepAwake };
}

/** @param {{ status: string }} snapshot */
function isHostingActive(snapshot) {
    return snapshot.status !== 'idle' && snapshot.status !== 'failed';
}

/** Asks before a quit that would cut players off. Resolves true to stop hosting and quit. */
async function confirmQuit() {
    const options = {
        type: /** @type {const} */ ('question'),
        buttons: ['Stop hosting and quit', 'Cancel'],
        defaultId: 1,
        cancelId: 1,
        message: 'Stop hosting and quit?',
        detail: 'Players on the current link will be disconnected.',
    };
    let result;
    if (mainWindow && !mainWindow.isDestroyed()) {
        result = await dialog.showMessageBox(mainWindow, options);
    } else {
        result = await dialog.showMessageBox(options);
    }
    return result.response === 0;
}

/** The system folder picker for the data folder. Resolves null when cancelled. */
async function chooseFolder() {
    const options = {
        title: 'Choose the data folder',
        properties: /** @type {const} */ (['openDirectory', 'createDirectory']),
    };
    let result;
    if (mainWindow && !mainWindow.isDestroyed()) {
        result = await dialog.showOpenDialog(mainWindow, options);
    } else {
        result = await dialog.showOpenDialog(options);
    }

    if (result.canceled || result.filePaths.length === 0) {
        return null;
    }
    return result.filePaths[0];
}

/**
 * Opens the data folder in the system file browser, creating it first: the server only makes it
 * on its first start. Resolves '' on success, otherwise the error.
 * @param {string} folderPath
 */
async function openFolder(folderPath) {
    try {
        fs.mkdirSync(folderPath, { recursive: true });
    } catch (error) {
        return /** @type {Error} */ (error).message;
    }
    return shell.openPath(folderPath);
}

// --- Window --------------------------------------------------------------------------------

/** @param {BrowserWindow} window */
async function loadRenderer(window) {
    if (RENDERER_DEV_URL) {
        await window.loadURL(RENDERER_DEV_URL);
        return;
    }
    if (fs.existsSync(RENDERER_FILE)) {
        await window.loadFile(RENDERER_FILE);
        return;
    }
    await window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(PLACEHOLDER_HTML)}`);
}

/**
 * Locks the page in: it can't navigate away, open windows or get any permission (camera,
 * notifications and so on) beyond clipboard writes; see pagePermissions.js. Links go through
 * window.launcher instead, where main checks them.
 * @param {BrowserWindow} window
 */
function lockDownPage(window) {
    window.webContents.on('will-navigate', (event) => event.preventDefault());
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.session.setPermissionRequestHandler((_webContents, permission, callback) => {
        callback(isPermissionAllowed(permission));
    });
    window.webContents.session.setPermissionCheckHandler((_webContents, permission) => {
        return isPermissionAllowed(permission);
    });
}

/**
 * The launcher window, sandboxed and isolated from Node; see lockDownPage for the rest.
 * @param {{ getState(): { status: string } }} session
 */
function createWindow(session) {
    nativeTheme.themeSource = 'dark';
    const window = new BrowserWindow({
        width: 520,
        height: 760,
        minWidth: 400,
        minHeight: 560,
        title: APP_NAME,
        icon: ICON_PATH,
        backgroundColor: BACKGROUND_COLOR,
        webPreferences: {
            preload: PRELOAD_PATH,
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
        },
    });
    lockDownPage(window);

    // Closing while hosting goes through app.quit(), so the window's X, Cmd+Q and the menu all
    // share the one "Stop hosting and quit?" prompt in installQuitCleanup. Once the session is
    // stopped the window closes normally.
    window.on('close', (event) => {
        if (isHostingActive(session.getState())) {
            event.preventDefault();
            app.quit();
        }
    });
    window.on('closed', () => {
        mainWindow = null;
    });

    loadRenderer(window).catch((error) => console.error('Loading the launcher page failed:', error));
    return window;
}

function getLauncherWebContents() {
    if (mainWindow === null || mainWindow.isDestroyed()) {
        return null;
    }
    return mainWindow.webContents;
}

/**
 * @param {string} channel
 * @param {unknown} payload
 */
function sendToRenderer(channel, payload) {
    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(channel, payload);
    }
}

// --- Lifecycle -----------------------------------------------------------------------------

/**
 * The in-app updater. electron-updater is loaded only on builds that can install, so macOS and
 * running from source never touch it.
 * @param {{ getState(): { status: string } }} session
 */
async function createUpdater(session) {
    const support = inAppInstallSupport({ platform: process.platform, isPackaged: app.isPackaged, env: process.env });
    let updater = null;
    if (support.canInstall) {
        // CommonJS: autoUpdater is a lazy getter on module.exports, so it's read off the default.
        const { default: electronUpdater } = await import('electron-updater');
        updater = electronUpdater.autoUpdater;
    }

    return createAppUpdater({
        updater,
        support,
        isHostingActive: () => isHostingActive(session.getState()),
    });
}

async function startLauncher() {
    const { session, settingsStore, keepAwake } = createHosting();
    const appUpdater = await createUpdater(session);

    installQuitCleanup({ session, app, signalTarget: process, confirmQuit });

    // No File/Edit/View/Window bar on Windows and Linux. macOS keeps its default menu: it sits in
    // the system bar, not the window, and carries Cmd+Q and the copy/paste shortcuts.
    if (process.platform !== 'darwin') {
        Menu.setApplicationMenu(null);
    }

    registerIpcHandlers({
        ipcMain,
        session,
        settingsStore,
        keepAwake,
        appUpdater,
        appVersion: app.getVersion(),
        openExternal: (url) => shell.openExternal(url),
        openFolder,
        chooseFolder,
        send: sendToRenderer,
        isTrustedSender: createSenderCheck({
            getWebContents: getLauncherWebContents,
            rendererFileUrl: pathToFileURL(RENDERER_FILE).href,
            rendererDevUrl: RENDERER_DEV_URL,
        }),
    });

    mainWindow = createWindow(session);
}

function focusMainWindow() {
    if (!mainWindow) {
        return;
    }
    if (mainWindow.isMinimized()) {
        mainWindow.restore();
    }
    mainWindow.focus();
}

// Dev has its own settings, data and single-instance lock, so it runs beside an installed launcher
// and never touches its rooms.
if (DEV_MODE) {
    app.setPath('userData', `${app.getPath('userData')}-dev`);
}

// One launcher per user: a second copy would fight over the port and the data folder.
if (app.requestSingleInstanceLock()) {
    app.on('second-instance', focusMainWindow);
    app.whenReady().then(startLauncher).catch((error) => {
        console.error('Starting the launcher failed:', error);
        app.exit(1);
    });
} else {
    app.quit();
}
