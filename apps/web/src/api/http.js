// JSON over fetch to the Play server's /api routes. Same origin, so the httpOnly identity cookie
// rides along on its own; the client never reads it.

/**
 * A refused request: `status` (HTTP), `code` (protocol ERROR_CODE) and a sentence for people. When
 * a match is on, a refused join also has `awaySeats`, the seats whose players are away.
 */
export class ApiError extends Error {
    constructor({ status, code, message, gameError, awaySeats }) {
        super(message || 'Something went wrong');
        this.name = 'ApiError';
        this.status = status;
        this.code = code ?? 'internal';
        this.gameError = gameError ?? null;
        this.awaySeats = awaySeats ?? [];
    }
}

/** The best sentence to show for an error from anywhere (ApiError, a realtime refusal, a throw). */
export function errorMessage(error) {
    if (error?.gameError?.message) {
        return error.gameError.message;
    }
    if (error?.message) {
        return error.message;
    }
    return 'Something went wrong';
}

async function readBody(response) {
    const text = await response.text();
    if (!text) {
        return null;
    }
    try {
        return JSON.parse(text);
    } catch {
        return null;
    }
}

/**
 * Sends a request and returns the parsed JSON body; throws ApiError for any non-2xx answer and
 * for network failures (status 0, code 'network').
 */
export async function apiRequest(path, { method = 'GET', body } = {}) {
    let response;
    try {
        response = await fetch(path, {
            method,
            credentials: 'same-origin',
            headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
            body: body === undefined ? undefined : JSON.stringify(body),
        });
    } catch {
        throw new ApiError({ status: 0, code: 'network', message: 'Can\'t reach the server. Check your connection.' });
    }

    const data = await readBody(response);
    if (!response.ok) {
        throw new ApiError({ status: response.status, ...(data ?? {}) });
    }
    return data;
}

export const api = {
    get: (path) => apiRequest(path),
    post: (path, body = {}) => apiRequest(path, { method: 'POST', body }),
    patch: (path, body) => apiRequest(path, { method: 'PATCH', body }),
    delete: (path) => apiRequest(path, { method: 'DELETE' }),
};
