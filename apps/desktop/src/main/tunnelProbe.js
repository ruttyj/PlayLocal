// Waits until a fresh quick-tunnel URL answers from the internet. cloudflared reports a
// registered connection before the trycloudflare hostname resolves in public DNS, so a link
// shown at that moment often fails for its first few seconds; worse, a browser or OS that
// looks the name up too early can cache the "no such host" answer for minutes. The launcher
// therefore shows the link only once this probe has reached the server through it.
//
// The probe resolves the name through public resolvers, not this computer's, so probing early
// can't leave a cached failure on the host's own machine. It then asks the server's
// /api/health over HTTPS at the address found, with the real hostname for TLS.
import { Resolver } from 'node:dns/promises';
import https from 'node:https';

// Public resolvers: what friends' devices will see, and outside this computer's DNS cache.
const PUBLIC_DNS_SERVERS = ['1.1.1.1', '8.8.8.8'];
const DNS_TIMEOUT_MS = 2000;
const REQUEST_TIMEOUT_MS = 4000;

export const DEFAULT_PROBE_INTERVAL_MS = 1000;
// A tunnel that registered a connection but still doesn't answer after this long is shown
// anyway: hiding the link forever would be worse than a link that may need a moment.
export const DEFAULT_PROBE_TIMEOUT_MS = 60 * 1000;

// --- One check -----------------------------------------------------------------------------

/**
 * The first IPv4 address public DNS gives `hostname`, or null when it doesn't resolve yet.
 * @param {string} hostname
 * @returns {Promise<string | null>}
 */
async function resolvePublicly(hostname) {
    const resolver = new Resolver({ timeout: DNS_TIMEOUT_MS, tries: 1 });
    resolver.setServers(PUBLIC_DNS_SERVERS);
    try {
        const addresses = await resolver.resolve4(hostname);
        return addresses[0] ?? null;
    } catch {
        return null;
    }
}

/**
 * GET `url`/api/health at `address`, keeping the URL's hostname for TLS and the Host header.
 * @param {URL} url
 * @param {string} address
 * @param {AbortSignal} signal
 * @returns {Promise<boolean>} true for a 200
 */
function requestHealth(url, address, signal) {
    return new Promise((resolve) => {
        const request = https.request(
            new URL('/api/health', url),
            {
                method: 'GET',
                timeout: REQUEST_TIMEOUT_MS,
                signal,
                // Connect to the publicly resolved address instead of asking this computer's DNS.
                lookup: (hostname, options, callback) => {
                    if (options.all) {
                        callback(null, [{ address, family: 4 }]);
                        return;
                    }
                    callback(null, address, 4);
                },
            },
            (response) => {
                response.resume();
                resolve(response.statusCode === 200);
            },
        );
        request.on('timeout', () => request.destroy());
        request.on('error', () => resolve(false));
        request.end();
    });
}

/**
 * Whether the server answers through the public URL right now.
 * @param {string} publicUrl
 * @param {AbortSignal} signal
 * @returns {Promise<boolean>}
 */
export async function checkPublicUrl(publicUrl, signal) {
    const url = new URL(publicUrl);
    const address = await resolvePublicly(url.hostname);
    if (address === null) {
        return false;
    }
    return requestHealth(url, address, signal);
}

// --- Waiting -------------------------------------------------------------------------------

/**
 * Resolves after `ms`, or rejects with the signal's reason once it aborts.
 * @param {number} ms
 * @param {AbortSignal} signal
 * @returns {Promise<void>}
 */
function sleep(ms, signal) {
    return new Promise((resolve, reject) => {
        const handle = setTimeout(() => {
            signal.removeEventListener('abort', onAbort);
            resolve();
        }, ms);
        function onAbort() {
            clearTimeout(handle);
            reject(signal.reason);
        }
        signal.addEventListener('abort', onAbort, { once: true });
    });
}

/**
 * @typedef {object} WaitForPublicUrlInput
 * @property {string} url
 * @property {AbortSignal} signal   aborting rejects with the signal's reason
 * @property {(url: string, signal: AbortSignal) => Promise<boolean>} [check]  defaults to
 *   checkPublicUrl
 * @property {() => number} [now]           defaults to Date.now
 * @property {number} [intervalMs]          between checks
 * @property {number} [timeoutMs]           when to give up waiting
 */

/**
 * Checks `url` until it answers. Resolves true once it does, false if it still doesn't after
 * `timeoutMs`; rejects with the signal's reason when aborted.
 * @param {WaitForPublicUrlInput} input
 * @returns {Promise<boolean>}
 */
export async function waitForPublicUrl({
    url,
    signal,
    check = checkPublicUrl,
    now = Date.now,
    intervalMs = DEFAULT_PROBE_INTERVAL_MS,
    timeoutMs = DEFAULT_PROBE_TIMEOUT_MS,
}) {
    const deadline = now() + timeoutMs;

    while (true) {
        signal.throwIfAborted();
        const isReachable = await check(url, signal);
        signal.throwIfAborted();
        if (isReachable) {
            return true;
        }

        if (now() + intervalMs >= deadline) {
            return false;
        }
        await sleep(intervalMs, signal);
    }
}
