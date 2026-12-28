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

    /** The presets, for every game, of the other players with this player's name: whoever was here last first. */
    listOfNamesakes({ id, displayName }) {
        return this.select(
            `player_id IN (SELECT id FROM players WHERE display_name = ? COLLATE NOCASE AND id <> ?)
                ORDER BY (SELECT last_seen FROM players WHERE players.id = player_id) DESC`,
            displayName,
            id,
        );
    }
}
