// Electron wraps an error thrown in a main-process handler as
// "Error invoking remote method 'launcher:start': Error: <message>". The user only needs the
// message: "Error invoking remote method 'x': TypeError: bad port" -> "bad port".
const IPC_PREFIX = /^Error invoking remote method '[^']*': (?:[A-Za-z]*Error: )?/;

/**
 * @param {unknown} error
 * @returns {string}
 */
export function errorMessage(error) {
    let message = String(error);
    if (error instanceof Error) {
        message = error.message;
    }
    return message.replace(IPC_PREFIX, '');
}
