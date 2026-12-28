import React from 'react';
import { describeHosting, isSessionRunning } from './hostingStatus.js';

/**
 * The hosting status with Start, Stop and Retry. While there is a link to share, `children` is the
 * SharePanel: it goes under the status, which then sits on one line with Stop. While friends can
 * join, a light runs round the panel.
 * @param {{ session: ReturnType<typeof import('./launcherHooks.js').useHostingSession>,
 *   children?: React.ReactNode }} props
 */
export default function HostingPanel({ session, children }) {
    const { snapshot, actionError, start, stop, retry } = session;
    const status = describeHosting(snapshot);
    const isRunning = isSessionRunning(snapshot.status);
    const isFailed = snapshot.status === 'failed';
    const isStopping = snapshot.status === 'stopping';
    const hasLink = Boolean(children);

    let action = <button type="button" className="btn-primary button" onClick={start} disabled={isStopping}>Start hosting</button>;
    if (isRunning) {
        action = <button type="button" className={`btn-ghost button ${hasLink ? 'small' : ''}`} onClick={stop}>Stop hosting</button>;
    }
    if (isFailed) {
        action = <button type="button" className="btn-primary button" onClick={retry}>Try again</button>;
    }

    const port = snapshot.port !== null && `Server on this computer: port ${snapshot.port}`;

    // The status keeps its element when the link arrives, so that a screen reader announces the change.
    return (
        <section className={`glass panel ${snapshot.status === 'hosting' ? 'live' : ''}`} aria-labelledby="hosting-heading">
            <h2 id="hosting-heading" className={hasLink ? 'visually-hidden' : ''}>Hosting</h2>
            <div className={`status-block ${hasLink ? 'with-link' : ''}`}>
                <p className="status-line" role="status">
                    <span className={`status-dot tone-${status.tone}`} aria-hidden="true" />
                    <span>
                        {status.label}
                        {hasLink && port && <small>{port}</small>}
                    </span>
                </p>
                {isFailed && snapshot.error && <p role="alert" className="error-text">{snapshot.error}</p>}
                {actionError && <p role="alert" className="error-text">{actionError}</p>}
                <div className="actions">{action}</div>
            </div>
            {!hasLink && port && <p className="muted">{port}</p>}
            {hasLink && <div className="divider" />}
            {children}
        </section>
    );
}
