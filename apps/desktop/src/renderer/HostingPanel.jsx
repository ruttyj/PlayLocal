import React from 'react';
import { describeHosting, isSessionRunning } from './hostingStatus.js';

/**
 * The hosting status with Start, Stop and Retry.
 * @param {{ session: ReturnType<typeof import('./launcherHooks.js').useHostingSession> }} props
 */
export default function HostingPanel({ session }) {
    const { snapshot, actionError, start, stop, retry } = session;
    const status = describeHosting(snapshot);
    const isRunning = isSessionRunning(snapshot.status);
    const isFailed = snapshot.status === 'failed';
    const isStopping = snapshot.status === 'stopping';

    let action = <button type="button" className="button primary" onClick={start} disabled={isStopping}>Start hosting</button>;
    if (isRunning) {
        action = <button type="button" className="button" onClick={stop}>Stop hosting</button>;
    }
    if (isFailed) {
        action = <button type="button" className="button primary" onClick={retry}>Try again</button>;
    }

    return (
        <section className="panel" aria-labelledby="hosting-heading">
            <h2 id="hosting-heading">Hosting</h2>
            <p className="status-line" role="status">
                <span className={`status-dot tone-${status.tone}`} aria-hidden="true" />
                {status.label}
            </p>
            {isFailed && snapshot.error && <p role="alert" className="error-text">{snapshot.error}</p>}
            {actionError && <p role="alert" className="error-text">{actionError}</p>}
            <div className="actions">{action}</div>
            {snapshot.port !== null && <p className="muted">Server on this computer: port {snapshot.port}</p>}
        </section>
    );
}
