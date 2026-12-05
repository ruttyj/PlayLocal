// What the launcher says about a hosting snapshot. Pure, so the wording for every status sits
// in one place and is tested without a browser.

/**
 * @typedef {'idle' | 'starting-server' | 'starting-tunnel' | 'hosting' | 'tunnel-restarting'
 *   | 'stopping' | 'failed'} HostingStatus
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
    'hosting': { label: 'Hosting: friends can join with the link', tone: 'ok' },
    'stopping': { label: 'Stopping…', tone: 'busy' },
    'failed': { label: 'Hosting stopped', tone: 'error' },
};

/**
 * @param {{ status: HostingStatus, retry: { attempt: number, maxRetries: number } | null }} snapshot
 * @returns {StatusLine}
 */
export function describeHosting(snapshot) {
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
        || status === 'hosting'
        || status === 'tunnel-restarting';
}

/**
 * True while hosting is on its way up (server, then tunnel), so the launcher shows a loading
 * panel instead of a half-ready share link and seat.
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
    return status === 'starting-tunnel' || status === 'hosting' || status === 'tunnel-restarting';
}
