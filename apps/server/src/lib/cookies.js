import crypto from 'node:crypto';

// Reading, writing and signing cookies. Hand-written because the server needs the same parsing
// for HTTP requests and WebSocket upgrades, and it is a few lines.

// --- Parsing and writing ------------------------------------------------

/** "a=1; b=two" -> Map { a => '1', b => 'two' }. Malformed pairs are skipped. */
export function parseCookieHeader(header) {
    const cookies = new Map();
    if (typeof header !== 'string') {
        return cookies;
    }

    for (const pair of header.split(';')) {
        const separator = pair.indexOf('=');
        if (separator === -1) {
            continue;
        }

        const name = pair.slice(0, separator).trim();
        const rawValue = pair.slice(separator + 1).trim();
        if (name === '' || cookies.has(name)) {
            continue;
        }
        try {
            cookies.set(name, decodeURIComponent(rawValue));
        } catch {
            // A value with a broken %-escape isn't one we set; ignore it.
        }
    }
    return cookies;
}

/**
 * A Set-Cookie header value. Always httpOnly, SameSite=Lax and Path=/. `maxAgeSeconds` 0 deletes
 * the cookie; `secure` adds Secure (for https, which the tunnel gives).
 */
export function serializeCookie(name, value, { maxAgeSeconds, secure }) {
    const parts = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSeconds}`];
    if (secure) {
        parts.push('Secure');
    }
    return parts.join('; ');
}

// --- Signing ------------------------------------------------------------

function hmac(secret, text) {
    return crypto.createHmac('sha256', secret).update(text).digest('base64url');
}

/** Constant-time comparison of two strings, false when the lengths differ. */
export function safeEqual(left, right) {
    const leftBytes = Buffer.from(String(left));
    const rightBytes = Buffer.from(String(right));
    if (leftBytes.length !== rightBytes.length) {
        return false;
    }
    return crypto.timingSafeEqual(leftBytes, rightBytes);
}

/**
 * "payload" -> "payload.signature". The payload may contain dots: unsign splits at the last one,
 * and a base64url signature never contains one.
 */
export function sign(secret, payload) {
    return `${payload}.${hmac(secret, payload)}`;
}

/** The payload of a value sign() made with this secret, or null when the signature doesn't match. */
export function unsign(secret, signed) {
    if (typeof signed !== 'string') {
        return null;
    }

    const separator = signed.lastIndexOf('.');
    if (separator === -1) {
        return null;
    }

    const payload = signed.slice(0, separator);
    const signature = signed.slice(separator + 1);
    if (!safeEqual(signature, hmac(secret, payload))) {
        return null;
    }
    return payload;
}

/** A keyed hash of `text`, for values that only need to be recomputed and compared. */
export function keyedHash(secret, text) {
    return hmac(secret, text);
}

/** SHA-256 of `text` as hex, for storing tokens. */
export function sha256(text) {
    return crypto.createHash('sha256').update(text).digest('hex');
}
