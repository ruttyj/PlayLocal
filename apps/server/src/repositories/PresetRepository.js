import { TableRepository } from './TableRepository.js';

// presets: a game's options a player saved under a name.

const SPEC = {
    table: 'presets',
    key: ['id'],
    fields: [
        { field: 'id', column: 'id' },
        { field: 'playerId', column: 'player_id' },
        { field: 'gameId', column: 'game_id' },
        { field: 'name', column: 'name' },
        { field: 'options', column: 'options_json', type: 'json' },
    ],
};

export class PresetRepository extends TableRepository {
    constructor(database) {
        super(database, SPEC);
    }

    /** The player's presets for one game, by name. */
    listFor(playerId, gameId) {
        return this.select('player_id = ? AND game_id = ? ORDER BY name', playerId, gameId);
    }
}
