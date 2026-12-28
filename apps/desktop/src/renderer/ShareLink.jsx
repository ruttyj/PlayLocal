import React from 'react';
import QrCode from './QrCode.jsx';
import { COPY_LABELS, useCopyState } from './launcherHooks.js';

function CopyIcon() {
    return (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="9" y="8" width="11" height="13" rx="2" />
            <path d="M5 16V5a2 2 0 012-2h9" />
        </svg>
    );
}

/**
 * A link to pass on: its QR code beside the link and a Copy button. `heading` goes above the link,
 * and `children` is the button after Copy.
 * @param {{ url: string, qrLabel: string, heading?: React.ReactNode, children: React.ReactNode }} props
 */
export default function ShareLink({ url, qrLabel, heading, children }) {
    const { state: copyState, copy } = useCopyState();

    return (
        <div className="share">
            <QrCode url={url} label={qrLabel} />
            <div className="share-text">
                {heading}
                <p className="well share-url">{url}</p>
                <div className="actions">
                    <button type="button" className="btn-primary button" onClick={() => copy(url)}>
                        <CopyIcon />
                        {COPY_LABELS[copyState]}
                    </button>
                    {children}
                </div>
            </div>
        </div>
    );
}
