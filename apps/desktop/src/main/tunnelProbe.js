// Waits until a fresh quick-tunnel URL answers from the internet. cloudflared reports a
// registered connection before the trycloudflare hostname resolves in public DNS, so a link
// shown at that moment often fails for its first few seconds; worse, a browser or OS that
// looks the name up too early can cache the "no such host" answer for minutes. The launcher
// therefore shows the link only once this probe has reached the server through it.
//
// Cloudflare can take 20 minutes or more to set the name up (cloudflare/cloudflared#1835), and
// answers 530 until then. A new tunnel would start that wait again, so the probe never gives up.
//
// The probe must never look the new hostname up in DNS, on any server. Asked too early, every
// resolver, including Cloudflare's own nameservers, caches the "no such host" answer for a
// minute or more, so the lookup itself would break the link for everyone. Instead it connects to
// Cloudflare's edge at the address of api.trycloudflare.com, which serves every quick tunnel,
// and asks for the server's /api/health there under the tunnel's hostname.
import { Resolver } from 'node:dns/promises';
import https from 'node:https';

// A long-lived name on the same edge addresses as every quick tunnel, so it is safe to look up.
const EDGE_HOSTNAME = 'api.trycloudflare.com';
const PUBLIC_DNS_SERVERS = ['1.1.1.1', '8.8.8.8'];
const DNS_TIMEOUT_MS = 2000;
const REQUEST_TIMEOUT_MS = 4000;

export const DEFAULT_PROBE_INTERVAL_MS = 1000;
// Most links work within the first minute. After that the checks slow down, since the wait can be long.
export const DEFAULT_QUICK_CHECKS_MS = 60 * 1000;
export const DEFAULT_SLOW_INTERVAL_MS = 10 * 1000;
// The edge also remembers a miss: a check 3 s after the tunnel registered got error 530 for the
// next 30 s, while a first check after 6 s or more succeeded at once. So wait before asking.
export const DEFAULT_SETTLE_MS = 8000;
// A new tunnel can answer once and then fail again while it spreads across the edge, so it must
// answer this many checks in a row.
export const DEFAULT_REQUIRED_ANSWERS = 3;
// This many checks in a row that never reached the edge mean this computer can't check the link,
// rather than one lost request.
export const DEFAULT_UNCHECKABLE_AFTER = 5;

// --- One check -----------------------------------------------------------------------------

/**
 * The addresses of Cloudflare's quick-tunnel edge, or an empty list when the lookup fails.
 * @returns {Promise<string[]>}
 */
async function resolveEdgeAddresses() {
    const resolver = new Resolver({ timeout: DNS_TIMEOUT_MS, tries: 1 });
    resolver.setServers(PUBLIC_DNS_SERVERS);
    try {
        return await resolver.resolve4(EDGE_HOSTNAME);
    } catch {
        return [];
    }
}

/**
 * GET `url`/api/health at `address`, keeping the URL's hostname for TLS and the Host header.
 * @param {URL} url
 * @param {string} address
 * @param {AbortSignal} signal
 * @returns {Promise<boolean | null>} true for a 200, false for any other answer, null when none came
 */
function requestHealth(url, address, signal) {
    return new Promise((resolve) => {
        const request = https.request(
            new URL('/api/health', url),
            {
                method: 'GET',
                // A fresh connection each time, so every check tests the edge anew.
                agent: false,
                timeout: REQUEST_TIMEOUT_MS,
                signal,
                // Connect to the edge address without looking the tunnel's hostname up.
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
        request.on('error', () => resolve(null));
        request.end();
    });
}

/**
 * Whether the server answers through the public URL right now, at every edge address. Null when
 * the edge couldn't be asked, for example on a network that blocks it: that says nothing about
 * the URL.
 * @param {string} publicUrl
 * @param {AbortSignal} signal
 * @returns {Promise<boolean | null>}
 */
export async function checkPublicUrl(publicUrl, signal) {
    const url = new URL(publicUrl);
    const addresses = await resolveEdgeAddresses();
    if (addresses.length === 0) {
        return null;
    }

    const answers = await Promise.all(addresses.map((address) => requestHealth(url, address, signal)));
    if (answers.includes(false)) {
        return false;
    }
    if (answers.includes(null)) {
        return null;
    }
    return true;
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
 * @property {(isCheckable: boolean) => void} [onCheckable]  false once the edge can't be reached
 *   from this computer, true when it answers again but the URL doesn't work yet
 * @property {(url: string, signal: AbortSignal) => Promise<boolean | null>} [check]  defaults to
 *   checkPublicUrl
 * @property {() => number} [now]           defaults to Date.now
 * @property {number} [settleMs]            before the first check
 * @property {number} [intervalMs]          between checks at first
 * @property {number} [quickChecksMs]       how long the checks keep to intervalMs
 * @property {number} [slowIntervalMs]      between checks after that
 * @property {number} [uncheckableAfter]    checks in a row without an answer before onCheckable(false)
 * @property {number} [requiredAnswers]     successful checks in a row before the URL counts as up
 */

/**
 * Checks `url` until it answers steadily, however long that takes. Rejects with the signal's
 * reason when aborted, which is the only other way it ends.
 * @param {WaitForPublicUrlInput} input
 * @returns {Promise<void>}
 */
export async function waitForPublicUrl({
    url,
    signal,
    onCheckable = () => {},
    check = checkPublicUrl,
    now = Date.now,
    settleMs = DEFAULT_SETTLE_MS,
    intervalMs = DEFAULT_PROBE_INTERVAL_MS,
    quickChecksMs = DEFAULT_QUICK_CHECKS_MS,
    slowIntervalMs = DEFAULT_SLOW_INTERVAL_MS,
    uncheckableAfter = DEFAULT_UNCHECKABLE_AFTER,
    requiredAnswers = DEFAULT_REQUIRED_ANSWERS,
}) {
    const quickUntil = now() + quickChecksMs;
    let answersInARow = 0;
    let missesInARow = 0;

    signal.throwIfAborted();
    await sleep(settleMs, signal);
    while (true) {
        signal.throwIfAborted();
        const answer = await check(url, signal);
        signal.throwIfAborted();

        if (answer) {
            answersInARow += 1;
        } else {
            answersInARow = 0;
        }
        if (answersInARow >= requiredAnswers) {
            return;
        }

        if (answer === null) {
            missesInARow += 1;
        } else {
            missesInARow = 0;
        }
        if (missesInARow === uncheckableAfter) {
            onCheckable(false);
        }
        if (answer === false) {
            onCheckable(true);
        }

        // A link that has just started to answer is about to be shown, so it isn't kept waiting.
        const isQuick = now() < quickUntil || answersInARow > 0;
        await sleep(isQuick ? intervalMs : slowIntervalMs, signal);
    }
}
