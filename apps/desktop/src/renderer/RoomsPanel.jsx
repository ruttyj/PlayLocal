import React from 'react';
import RoomPlayer from './RoomPlayer.jsx';
import { describeRoom, describeTotals } from './roomList.js';

/**
 * The server's open rooms with their players. `rooms` is null until the first list arrives;
 * `tunnelUrl` is the live share link, null while there is none.
 * @param {{ launcher: any, rooms: import('./roomList.js').RoomSummary[] | null,
 *   tunnelUrl: string | null }} props
 */
export default function RoomsPanel({ launcher, rooms, tunnelUrl }) {
    let body = <p className="muted">Loading rooms…</p>;
    if (rooms !== null && rooms.length === 0) {
        body = <p className="muted">No open rooms yet. Open your seat to create one.</p>;
    }
    if (rooms !== null && rooms.length > 0) {
        body = (
            <ul className="rooms">
                {rooms.map((room) => {
                    const lines = describeRoom(room);
                    // In dev mode an edit reloads this page but not the main process, and one from
                    // before the player list sends no members.
                    const members = room.members ?? [];
                    return (
                        <li key={room.id} className="rooms">
                            <div className="well room">
                                <div>
                                    <p className="room-title">{lines.title}</p>
                                    <p className="muted">{lines.status} · {lines.players}</p>
                                </div>
                                <code className="room-code">{lines.code}</code>
                            </div>
                            <ul className="rooms" aria-label={`Players in room ${lines.code}`}>
                                {members.map((player) => (
                                    <RoomPlayer
                                        key={player.playerId}
                                        launcher={launcher}
                                        roomId={room.id}
                                        player={player}
                                        tunnelUrl={tunnelUrl}
                                    />
                                ))}
                            </ul>
                        </li>
                    );
                })}
            </ul>
        );
    }

    return (
        <section className="glass panel" aria-labelledby="rooms-heading">
            <div className="panel-heading">
                <h2 id="rooms-heading">Open rooms</h2>
                {rooms !== null && <span className="muted">{describeTotals(rooms)}</span>}
            </div>
            {body}
        </section>
    );
}
