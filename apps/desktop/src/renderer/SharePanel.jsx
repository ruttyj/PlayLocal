import React from 'react';
import ShareLink from './ShareLink.jsx';
import { useRequestError } from './launcherHooks.js';

function OpenIcon() {
    return (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M7 17L17 7M9 7h8v8" />
        </svg>
    );
}

/**
 * The public link friends join with, inside the hosting panel. Shows a banner when a reconnected
 * tunnel came up on a new link that players must rescan.
 * @param {{ launcher: any, url: string, urlChange: { previousUrl: string, url: string } | null,
 *   onDismissUrlChange: () => void }} props
 */
export default function SharePanel({ launcher, url, urlChange, onDismissUrlChange }) {
    const { error, run } = useRequestError();

    return (
        <>
            {urlChange && (
                <div role="alert" className="banner">
                    <p>The link changed after a reconnect. Players need the new link or QR code.</p>
                    <button type="button" className="btn-ghost button small" onClick={onDismissUrlChange}>Got it</button>
                </div>
            )}
            <ShareLink url={url} qrLabel="QR code for the share link" heading={<h2>Share link</h2>}>
                <button
                    type="button"
                    className="btn-ghost button"
                    aria-label="Open in browser"
                    title="Open in browser"
                    onClick={() => run(() => launcher.openExternal(url))}
                >
                    <OpenIcon />
                </button>
            </ShareLink>
            {error && <p role="alert" className="error-text">{error}</p>}
            <p className="muted">A new trycloudflare link is made every time you start hosting.</p>
        </>
    );
}
