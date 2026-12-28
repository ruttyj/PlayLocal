// Exposes window.launcher to the launcher page. Nothing else from Electron or Node reaches the
// page, and every request is checked again in the main process (src/main/ipc.js).
//
// The window runs sandboxed, and a sandboxed preload can only require 'electron' and a few
// built-ins. So the channel names are copied here rather than required from
// src/shared/ipcChannels.cjs; test/preload.test.js checks the two lists match.
const { contextBridge, ipcRenderer } = require('electron');

/** Renderer -> main requests. Must equal INVOKE_CHANNELS in src/shared/ipcChannels.cjs. */
const INVOKE_CHANNELS = Object.freeze({
    start: 'launcher:start',
    stop: 'launcher:stop',
    retry: 'launcher:retry',
    getState: 'launcher:get-state',
    getRooms: 'launcher:get-rooms',
    createResumeLink: 'launcher:create-resume-link',
    openHostSeat: 'launcher:open-host-seat',
    openExternal: 'launcher:open-external',
    getSettings: 'launcher:get-settings',
    saveSettings: 'launcher:save-settings',
    chooseDataDir: 'launcher:choose-data-dir',
    resetDataDir: 'launcher:reset-data-dir',
    openDataDir: 'launcher:open-data-dir',
    getUpdateStatus: 'launcher:get-update-status',
    downloadUpdate: 'launcher:download-update',
    installUpdate: 'launcher:install-update',
    getPowerStatus: 'launcher:get-power-status',
    getAppInfo: 'launcher:get-app-info',
});

/** Main -> renderer pushes. Must equal EVENT_CHANNELS in src/shared/ipcChannels.cjs. */
const EVENT_CHANNELS = Object.freeze({
    state: 'launcher:state',
    urlChanged: 'launcher:url-changed',
    rooms: 'launcher:rooms',
    powerStatus: 'launcher:power-status',
    updateStatus: 'launcher:update-status',
});

/**
 * Subscribes `callback` to a main-process push and returns the unsubscribe function. The
 * Electron event object is dropped so the page never sees `sender`.
 * @param {string} channel
 * @param {(payload: any) => void} callback
 * @returns {() => void}
 */
function subscribe(channel, callback) {
    if (typeof callback !== 'function') {
        throw new TypeError('callback must be a function');
    }

    /** @type {(event: unknown, payload: any) => void} */
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on(channel, listener);
    return () => {
        ipcRenderer.removeListener(channel, listener);
    };
}

const bridge = {
    start: () => ipcRenderer.invoke(INVOKE_CHANNELS.start),
    stop: () => ipcRenderer.invoke(INVOKE_CHANNELS.stop),
    retry: () => ipcRenderer.invoke(INVOKE_CHANNELS.retry),
    getState: () => ipcRenderer.invoke(INVOKE_CHANNELS.getState),
    onState: (callback) => subscribe(EVENT_CHANNELS.state, callback),
    onUrlChanged: (callback) => subscribe(EVENT_CHANNELS.urlChanged, callback),
    getRooms: () => ipcRenderer.invoke(INVOKE_CHANNELS.getRooms),
    onRooms: (callback) => subscribe(EVENT_CHANNELS.rooms, callback),
    createResumeLink: (player) => ipcRenderer.invoke(INVOKE_CHANNELS.createResumeLink, player),
    openHostSeat: () => ipcRenderer.invoke(INVOKE_CHANNELS.openHostSeat),
    openExternal: (url) => ipcRenderer.invoke(INVOKE_CHANNELS.openExternal, url),
    getSettings: () => ipcRenderer.invoke(INVOKE_CHANNELS.getSettings),
    saveSettings: (changes) => ipcRenderer.invoke(INVOKE_CHANNELS.saveSettings, changes),
    chooseDataDir: () => ipcRenderer.invoke(INVOKE_CHANNELS.chooseDataDir),
    resetDataDir: () => ipcRenderer.invoke(INVOKE_CHANNELS.resetDataDir),
    openDataDir: () => ipcRenderer.invoke(INVOKE_CHANNELS.openDataDir),
    getUpdateStatus: () => ipcRenderer.invoke(INVOKE_CHANNELS.getUpdateStatus),
    onUpdateStatus: (callback) => subscribe(EVENT_CHANNELS.updateStatus, callback),
    downloadUpdate: () => ipcRenderer.invoke(INVOKE_CHANNELS.downloadUpdate),
    installUpdate: () => ipcRenderer.invoke(INVOKE_CHANNELS.installUpdate),
    getPowerStatus: () => ipcRenderer.invoke(INVOKE_CHANNELS.getPowerStatus),
    onPowerStatus: (callback) => subscribe(EVENT_CHANNELS.powerStatus, callback),
    getAppInfo: () => ipcRenderer.invoke(INVOKE_CHANNELS.getAppInfo),
};

contextBridge.exposeInMainWorld('launcher', bridge);
