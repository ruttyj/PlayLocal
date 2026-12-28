// The launcher's IPC channel names, used by the main process (ipc.js) and the tests. The
// sandboxed preload can't require this file, so it keeps a copy; test/preload.test.js checks
// that the copy matches. CommonJS, like the preload it mirrors; main imports it as an ES module.

/** Renderer -> main requests, answered through ipcMain.handle / ipcRenderer.invoke. */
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

/** Main -> renderer pushes, sent with webContents.send and received with ipcRenderer.on. */
const EVENT_CHANNELS = Object.freeze({
    state: 'launcher:state',
    urlChanged: 'launcher:url-changed',
    rooms: 'launcher:rooms',
    powerStatus: 'launcher:power-status',
    updateStatus: 'launcher:update-status',
});

module.exports = { INVOKE_CHANNELS, EVENT_CHANNELS };
