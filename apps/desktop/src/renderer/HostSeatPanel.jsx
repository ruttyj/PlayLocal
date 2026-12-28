import React from 'react';
import { useRequestError } from './launcherHooks.js';

/**
 * Opens the host's own seat in their browser, signed in as the server host. The link (with the
 * host token) is built in the main process and never reaches this page.
 * @param {{ launcher: any }} props
 */
export default function HostSeatPanel({ launcher }) {
    const { error, run } = useRequestError();

    return (
        <section className="glass panel" aria-labelledby="seat-heading">
            <h2 id="seat-heading">Your seat</h2>
            <p className="muted">Play from this computer as the server host: you can run any room. Friends can host their own rooms from wherever they play.</p>
            <div className="actions">
                <button type="button" className="btn-primary button" onClick={() => run(() => launcher.openHostSeat())}>
                    Open my seat
                </button>
            </div>
            {error && <p role="alert" className="error-text">{error}</p>}
        </section>
    );
}
