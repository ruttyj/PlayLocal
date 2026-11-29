import { TableRepository } from './TableRepository.js';

// players: guest identities. The token itself is never stored, only its hash.

const SPEC = {
    table: 'players',
    key: ['id'],
    fields: [
        { field: 'id', column: 'id' },
        { field: 'displayName', column: 'display_name' },
        { field: 'tokenHash', column: 'token_hash' },
        { field: 'createdAt', column: 'created_at' },
        { field: 'lastSeen', column: 'last_seen' },
    ],
};

export class PlayerRepository extends TableRepository {
    constructor(database) {
        super(database, SPEC);
    }
}
