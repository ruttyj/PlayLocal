import React from 'react';
import { describeRoom, describeTotals } from './roomList.js';

/**
 * The server's open rooms with their player counts. `rooms` is null until the first list
 * arrives.
 * @param {{ rooms: import('./roomList.js').RoomSummary[] | null }} props
 */
export default function RoomsPanel({ rooms }) {
    let body = <p className="muted">Loading rooms…</p>;
    if (rooms !== null && rooms.length === 0) {
        body = <p className="muted">No open rooms yet. Open your seat to create one.</p>;
    }
    if (rooms !== null && rooms.length > 0) {
        body = (
            <ul className="rooms">
                {rooms.map((room) => {
                    const lines = describeRoom(room);
                    return (
                        <li key={room.id} className="room">
                            <div>
                                <p className="room-title">{lines.title}</p>
                                <p className="muted">{lines.status} · {lines.players}</p>
                            </div>
                            <code className="room-code">{lines.code}</code>
                        </li>
                    );
                })}
            </ul>
        );
    }

    return (
        <section className="panel" aria-labelledby="rooms-heading">
            <div className="panel-heading">
                <h2 id="rooms-heading">Open rooms</h2>
                {rooms !== null && <span className="muted">{describeTotals(rooms)}</span>}
            </div>
            {body}
        </section>
    );
}
