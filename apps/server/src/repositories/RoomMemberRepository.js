import { TableRepository } from './TableRepository.js';

// room_members: who is in which room, in which seat. The seat is the player's id inside a match.

const SPEC = {
    table: 'room_members',
    key: ['roomId', 'playerId'],
    fields: [
        { field: 'roomId', column: 'room_id' },
        { field: 'playerId', column: 'player_id' },
        { field: 'seat', column: 'seat' },
        { field: 'role', column: 'role' },
        { field: 'ready', column: 'ready', type: 'boolean' },
        { field: 'joinedAt', column: 'joined_at' },
        { field: 'voiceMuted', column: 'voice_muted', type: 'boolean' },
    ],
};

export class RoomMemberRepository extends TableRepository {
    constructor(database) {
        super(database, SPEC);
        this.listStatement = database.prepare(`
            SELECT m.*, p.display_name
            FROM room_members m JOIN players p ON p.id = m.player_id
            WHERE m.room_id = ?
            ORDER BY m.seat
        `);
    }

    /** The room's members in seat order, each with the player's `displayName`. */
    listByRoom(roomId) {
        const rows = this.listStatement.all(roomId);
        return rows.map((row) => ({ ...this.toRecord(row), displayName: row.display_name }));
    }
}
