// What the launcher says about a hosting snapshot. Pure, so the wording for every status sits
// in one place and is tested without a browser.

/**
 * @typedef {'idle' | 'starting-server' | 'starting-tunnel' | 'waiting-for-link' | 'hosting'
 *   | 'tunnel-restarting' | 'stopping' | 'failed'} HostingStatus
 */

/**
 * The status line's text and colour. off: nothing running; busy: on its way up or down;
 * ok: players can join; warn: working on a problem; error: stopped by a failure.
 * @typedef {{ label: string, tone: 'off' | 'busy' | 'ok' | 'warn' | 'error' }} StatusLine
 */

/** @type {Record<Exclude<HostingStatus, 'tunnel-restarting'>, StatusLine>} */
const STATUS_LINES = {
    'idle': { label: 'Not hosting', tone: 'off' },
    'starting-server': { label: 'Starting the server…', tone: 'busy' },
    'starting-tunnel': { label: 'Opening the share link…', tone: 'busy' },
    'waiting-for-link': { label: 'Cloudflare is still setting up your link; this can take several minutes', tone: 'busy' },
    'hosting': { label: 'Hosting: friends can join with the link', tone: 'ok' },
    'stopping': { label: 'Stopping…', tone: 'busy' },
    'failed': { label: 'Hosting stopped', tone: 'error' },
};

/** While waiting, the session shows the link only when this computer can't check it. */
const UNCHECKED_LINK = {
    label: "Your link couldn't be checked from this computer, so it may not work yet. Still checking…",
    tone: /** @type {const} */ ('warn'),
};

/**
 * @param {{ status: HostingStatus, url: string | null,
 *   retry: { attempt: number, maxRetries: number } | null }} snapshot
 * @returns {StatusLine}
 */
export function describeHosting(snapshot) {
    if (snapshot.status === 'waiting-for-link' && snapshot.url !== null) {
        return UNCHECKED_LINK;
    }
    if (snapshot.status !== 'tunnel-restarting') {
        return STATUS_LINES[snapshot.status];
    }

    if (snapshot.retry === null) {
        return { label: 'The share link dropped; reconnecting…', tone: 'warn' };
    }
    const { attempt, maxRetries } = snapshot.retry;
    return { label: `The share link dropped; reconnecting (attempt ${attempt} of ${maxRetries})…`, tone: 'warn' };
}

/**
 * True while the session is starting or hosting, so the main button offers Stop.
 * @param {HostingStatus} status
 */
export function isSessionRunning(status) {
    return status === 'starting-server'
        || status === 'starting-tunnel'
        || status === 'waiting-for-link'
        || status === 'hosting'
        || status === 'tunnel-restarting';
}

/**
 * True while hosting is on its way up (server, then tunnel), so the launcher shows a loading
 * panel instead of the host's seat. Waiting for the link isn't part of it: the host can play by then.
 * @param {HostingStatus} status
 */
export function isStartingUp(status) {
    return status === 'starting-server' || status === 'starting-tunnel';
}

/**
 * True while the server answers on this computer, so the host's seat and the rooms show.
 * @param {HostingStatus} status
 */
export function isServerUp(status) {
    return status === 'starting-tunnel'
        || status === 'waiting-for-link'
        || status === 'hosting'
        || status === 'tunnel-restarting';
}
