import React from 'react';
import QrCode from './QrCode.jsx';
import { useCopyState, useRequestError } from './launcherHooks.js';

const COPY_LABELS = {
    idle: 'Copy link',
    copied: 'Copied',
    failed: "Couldn't copy",
};

/**
 * The public link friends join with: a QR code, the link itself, Copy and Open. Shows a banner
 * when a reconnected tunnel came up on a new link that players must rescan.
 * @param {{ launcher: any, url: string, urlChange: { previousUrl: string, url: string } | null,
 *   onDismissUrlChange: () => void }} props
 */
export default function SharePanel({ launcher, url, urlChange, onDismissUrlChange }) {
    const { state: copyState, copy } = useCopyState();
    const { error, run } = useRequestError();

    return (
        <section className="panel" aria-labelledby="share-heading">
            <h2 id="share-heading">Share link</h2>
            {urlChange && (
                <div role="alert" className="banner">
                    <p>The link changed after a reconnect. Players need the new link or QR code.</p>
                    <button type="button" className="button small" onClick={onDismissUrlChange}>Got it</button>
                </div>
            )}
            <div className="share">
                <QrCode url={url} />
                <p className="share-url">{url}</p>
                <div className="actions">
                    <button type="button" className="button primary" onClick={() => copy(url)}>
                        {COPY_LABELS[copyState]}
                    </button>
                    <button type="button" className="button" onClick={() => run(() => launcher.openExternal(url))}>
                        Open in browser
                    </button>
                </div>
                <p className="muted">A new trycloudflare link is made every time you start hosting.</p>
                {error && <p role="alert" className="error-text">{error}</p>}
            </div>
        </section>
    );
}
