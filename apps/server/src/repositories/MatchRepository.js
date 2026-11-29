import { MATCH_STATUS } from '@play/protocol';
import { TableRepository } from './TableRepository.js';

// matches: how each match was set up (game, version, seed, options, seats) and how it ended. The
// match itself is the seed plus match_commands, replayed through the game.

const SPEC = {
    table: 'matches',
    key: ['id'],
    fields: [
        { field: 'id', column: 'id' },
        { field: 'roomId', column: 'room_id' },
        { field: 'gameId', column: 'game_id' },
        // JSON because a game's version may be a number or a string.
        { field: 'gameVersion', column: 'game_version', type: 'json' },
        { field: 'seed', column: 'seed' },
        { field: 'options', column: 'options_json', type: 'json' },
        // [{ seat, playerId }] in turn order.
        { field: 'seats', column: 'seats_json', type: 'json' },
        { field: 'status', column: 'status' },
        { field: 'startedAt', column: 'started_at' },
        { field: 'endedAt', column: 'ended_at' },
        { field: 'outcome', column: 'outcome_json', type: 'json' },
    ],
};

export class MatchRepository extends TableRepository {
    constructor(database) {
        super(database, SPEC);
    }

    /** The room's most recent match, or null. */
    findLatestForRoom(roomId) {
        const matches = this.select('room_id = ? ORDER BY started_at DESC, rowid DESC LIMIT 1', roomId);
        return matches[0] ?? null;
    }

    /** The room's active match, or null (a room has at most one). */
    findActiveForRoom(roomId) {
        const matches = this.select('room_id = ? AND status = ?', roomId, MATCH_STATUS.ACTIVE);
        return matches[0] ?? null;
    }

    /** Every active match, for rebuilding them at boot. */
    listActive() {
        return this.select('status = ? ORDER BY started_at', MATCH_STATUS.ACTIVE);
    }
}
