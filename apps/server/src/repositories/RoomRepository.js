import { ROOM_STATUS } from '@play/protocol';
import { TableRepository } from './TableRepository.js';

// rooms: one row per room, closed ones included (their matches are history).

const SPEC = {
    table: 'rooms',
    key: ['id'],
    fields: [
        { field: 'id', column: 'id' },
        { field: 'code', column: 'code' },
        { field: 'hostPlayerId', column: 'host_player_id' },
        { field: 'gameId', column: 'game_id' },
        { field: 'options', column: 'options_json', type: 'json' },
        { field: 'status', column: 'status' },
        { field: 'version', column: 'version' },
        { field: 'createdAt', column: 'created_at' },
        { field: 'updatedAt', column: 'updated_at' },
        // true, false, or null to follow the game's default.
        { field: 'voiceEnabled', column: 'voice_enabled', type: 'boolean' },
    ],
};

export class RoomRepository extends TableRepository {
    constructor(database) {
        super(database, SPEC);
    }

    /** The open (not closed) room with this code, or null. */
    findOpenByCode(code) {
        const rooms = this.select('code = ? AND status <> ?', code, ROOM_STATUS.CLOSED);
        return rooms[0] ?? null;
    }

    /** Every open room, newest first. */
    listOpen() {
        return this.select('status <> ? ORDER BY created_at DESC', ROOM_STATUS.CLOSED);
    }

    /** The open rooms `playerId` is a member of, newest first. */
    listOpenForPlayer(playerId) {
        return this.select(
            'status <> ? AND id IN (SELECT room_id FROM room_members WHERE player_id = ?) ORDER BY created_at DESC',
            ROOM_STATUS.CLOSED,
            playerId,
        );
    }

    /** How many open rooms `playerId` hosts. */
    countOpenHostedBy(playerId) {
        return this.select('status <> ? AND host_player_id = ?', ROOM_STATUS.CLOSED, playerId).length;
    }

    /** Open rooms not changed since `updatedBefore` (an ISO timestamp), oldest first. */
    listOpenIdleSince(updatedBefore) {
        return this.select('status <> ? AND updated_at < ? ORDER BY updated_at', ROOM_STATUS.CLOSED, updatedBefore);
    }
}
