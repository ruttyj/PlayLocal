// Which web permissions the launcher page gets. Everything is denied except:
//   clipboard-sanitized-write  the Copy buttons: Electron checks it on every
//                              navigator.clipboard.writeText. Reading the clipboard stays denied.
//   screen-wake-lock           keeping the screen on while the window shows (ui-kit useWakeLock)
const ALLOWED_PERMISSIONS = new Set(['clipboard-sanitized-write', 'screen-wake-lock']);

/**
 * @param {string} permission an Electron permission name
 * @returns {boolean}
 */
export function isPermissionAllowed(permission) {
    return ALLOWED_PERMISSIONS.has(permission);
}
