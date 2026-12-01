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
 * Tells the server the URL players reach it on (the tunnel's), or null when the tunnel is down,
 * so the web client's invite links use it even on the host's localhost seat. Throws when the
 * server refuses or doesn't answer.
 * @param {{ fetch: Function, port: number, hostToken: string, publicUrl: string | null }} input
 */
export async function reportPublicUrl({ fetch, port, hostToken, publicUrl }) {
    const response = await fetch(hostApiUrl(port, '/public-url'), {
        method: 'PUT',
        headers: { ...hostAuthHeaders(hostToken), 'content-type': 'application/json' },
        body: JSON.stringify({ publicUrl }),
        signal: AbortSignal.timeout(HOST_REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) {
        throw new Error(`PUT /api/host/public-url answered ${response.status}`);
    }
}
