// The game server's launcher-only routes (/api/host). They take the session's host token as a
// bearer token instead of cookies, so the launcher never signs in as a player. Always called on
// 127.0.0.1, so the token never travels through the tunnel.

// One request may not hang a caller, so each gets at most this long.
export const HOST_REQUEST_TIMEOUT_MS = 5000;

/**
 * The URL of a host route on the local server, e.g. hostApiUrl(7100, '/rooms') ->
 * 'http://127.0.0.1:7100/api/host/rooms'.
 * @param {number} port
 * @param {string} path
 */
export function hostApiUrl(port, path) {
    return `http://127.0.0.1:${port}/api/host${path}`;
}

/**
 * The headers that prove the request comes from the launcher.
 * @param {string} hostToken
 * @returns {Record<string, string>}
 */
export function hostAuthHeaders(hostToken) {
    return { authorization: `Bearer ${hostToken}` };
}

/**
 * Sends JSON to a host route and returns the answer. Throws when the server refuses or doesn't
 * answer.
 * @param {{ fetch: Function, port: number, hostToken: string }} server
 * @param {string} method
 * @param {string} path
 * @param {object} body
 */
async function sendJson({ fetch, port, hostToken }, method, path, body) {
    const response = await fetch(hostApiUrl(port, path), {
        method,
        headers: { ...hostAuthHeaders(hostToken), 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(HOST_REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) {
        throw new Error(`${method} /api/host${path} answered ${response.status}`);
    }
    return response;
}

/**
 * Tells the server the URL players reach it on (the tunnel's), or null when the tunnel is down,
 * so the web client's invite links use it even on the host's localhost seat. Throws when the
 * server refuses or doesn't answer.
 * @param {{ fetch: Function, port: number, hostToken: string, publicUrl: string | null }} input
 */
export async function reportPublicUrl({ publicUrl, ...server }) {
    await sendJson(server, 'PUT', '/public-url', { publicUrl });
}

/**
 * Asks the server for a one-time code that signs whoever opens it in as this player. Throws when
 * the server refuses or doesn't answer.
 * @param {{ fetch: Function, port: number, hostToken: string, playerId: string }} input
 * @returns {Promise<{ code: string, lifetimeMs: number }>}
 */
export async function requestResumeCode({ playerId, ...server }) {
    const response = await sendJson(server, 'POST', '/resume-code', { playerId });
    return response.json();
}
