// The public URL: the origin players reach this server on, such as the launcher's quick tunnel.
// The launcher only learns it after the server is up, so it is mutable: config gives the
// starting value (PUBLIC_URL) and the launcher sets or clears it through PUT /api/host/public-url.

/**
 * The origin of `value` when it is an absolute http(s) URL, else null. A path, query or trailing
 * slash is dropped: "https://x.trycloudflare.com/lobby?a=1" -> "https://x.trycloudflare.com".
 */
export function toPublicOrigin(value) {
    if (typeof value !== 'string') {
        return null;
    }

    let url;
    try {
        url = new URL(value.trim());
    } catch {
        return null;
    }

    const isWebUrl = url.protocol === 'https:' || url.protocol === 'http:';
    if (!isWebUrl) {
        return null;
    }
    return url.origin;
}

/** Holds the current public URL (an origin string, or null when unknown). */
export class PublicUrl {
    #origin;

    /** `initial` is an origin from toPublicOrigin, or null. */
    constructor(initial = null) {
        this.#origin = initial;
    }

    /** The current origin, or null. */
    get() {
        return this.#origin;
    }

    /** Sets the origin (already checked with toPublicOrigin), or clears it with null. */
    set(origin) {
        this.#origin = origin;
    }
}
