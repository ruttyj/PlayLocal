import { TableRepository } from './TableRepository.js';

// match_commands: every accepted command of every match, numbered from 1 within the match. The
// command is stored as the runtime logged it, playerId (the seat) included.

const SPEC = {
    table: 'match_commands',
    key: ['matchId', 'seq'],
    fields: [
        { field: 'matchId', column: 'match_id' },
        { field: 'seq', column: 'seq' },
        { field: 'playerId', column: 'player_id' },
        { field: 'command', column: 'command_json', type: 'json' },
        { field: 'createdAt', column: 'created_at' },
    ],
};

export class MatchCommandRepository extends TableRepository {
    constructor(database) {
        super(database, SPEC);
    }

    /** The match's commands after `afterSeq`, in order. */
    listAfter(matchId, afterSeq) {
        return this.select('match_id = ? AND seq > ? ORDER BY seq', matchId, afterSeq);
    }
}
