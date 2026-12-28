import React, { useState } from 'react';
import QrCode from './QrCode.jsx';
import { COPY_LABELS, useCopyState, useRequestError } from './launcherHooks.js';
import { describeResumeLink, isLinkCurrent } from './roomList.js';

/**
 * The one-time link that brings a player back: as a QR code, as text and to copy.
 * @param {{ link: import('./roomList.js').ResumeLink, name: string, onHide: () => void }} props
 */
function ResumeLinkCard({ link, name, onHide }) {
    const { state: copyState, copy } = useCopyState();

    return (
        <div className="share">
            <QrCode url={link.url} label={`QR code for ${name}'s way back`} />
            <p className="share-url">{link.url}</p>
            <div className="actions">
                <button type="button" className="button primary" onClick={() => copy(link.url)}>
                    {COPY_LABELS[copyState]}
                </button>
                <button type="button" className="button" onClick={onHide}>Hide</button>
            </div>
            <p className="muted">{describeResumeLink(link, name)}</p>
        </div>
    );
}

/**
 * One player of a room: whether they are connected, and a way back in for when their browser no
 * longer knows them. `tunnelUrl` is the live share link: a link made on another address is hidden.
 * @param {{ launcher: any, roomId: string, player: import('./roomList.js').RoomPlayer,
 *   tunnelUrl: string | null }} props
 */
export default function RoomPlayer({ launcher, roomId, player, tunnelUrl }) {
    const [link, setLink] = useState(null);
    const { error, run } = useRequestError();
    const name = player.displayName;

    async function requestLink() {
        const result = await launcher.createResumeLink({ roomId, playerId: player.playerId });
        if (result.ok) {
            setLink({ ...result, expiresAt: Date.now() + result.lifetimeMs });
        }
        return result;
    }

    return (
        <li className="rooms">
            <div className="panel-heading">
                <span className="status-line">
                    <span className={`status-dot ${player.online ? 'tone-ok' : 'tone-off'}`} aria-hidden="true" />
                    {name}
                    <span className="muted">{player.online ? 'connected' : 'away'}</span>
                </span>
                <button type="button" className="button small" aria-label={`Way-back link for ${name}`} onClick={() => run(requestLink)}>
                    Way-back link
                </button>
            </div>
            {error && <p role="alert" className="error-text">{error}</p>}
            {isLinkCurrent(link, tunnelUrl) && <ResumeLinkCard link={link} name={name} onHide={() => setLink(null)} />}
        </li>
    );
}
