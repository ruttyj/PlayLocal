import React, { useState } from 'react';
import ShareLink from './ShareLink.jsx';
import { useRequestError } from './launcherHooks.js';
import { describeResumeLink, isLinkCurrent } from './roomList.js';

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
                <button type="button" className="btn-ghost button small" aria-label={`Way-back link for ${name}`} onClick={() => run(requestLink)}>
                    Way-back link
                </button>
            </div>
            {error && <p role="alert" className="error-text">{error}</p>}
            {isLinkCurrent(link, tunnelUrl) && (
                <>
                    <ShareLink url={link.url} qrLabel={`QR code for ${name}'s way back`}>
                        <button type="button" className="btn-ghost button" onClick={() => setLink(null)}>Hide</button>
                    </ShareLink>
                    <p className="muted">{describeResumeLink(link, name)}</p>
                </>
            )}
        </li>
    );
}
