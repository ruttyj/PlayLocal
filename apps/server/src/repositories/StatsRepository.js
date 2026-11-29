import { TableRepository } from './TableRepository.js';

// stats: matches played and won, per player and game.

const SPEC = {
    table: 'stats',
    key: ['playerId', 'gameId'],
    fields: [
        { field: 'playerId', column: 'player_id' },
        { field: 'gameId', column: 'game_id' },
        { field: 'played', column: 'played' },
        { field: 'won', column: 'won' },
    ],
};

export class StatsRepository extends TableRepository {
    constructor(database) {
        super(database, SPEC);
        this.recordStatement = database.prepare(`
            INSERT INTO stats (player_id, game_id, played, won) VALUES (?, ?, 1, ?)
            ON CONFLICT (player_id, game_id) DO UPDATE SET played = played + 1, won = won + excluded.won
        `);
    }

    /** Counts one finished match for the player, and a win when `didWin`. */
    recordResult(playerId, gameId, didWin) {
        this.recordStatement.run(playerId, gameId, didWin ? 1 : 0);
    }

    /** The player's stats for every game they have played. */
    listForPlayer(playerId) {
        return this.select('player_id = ? ORDER BY game_id', playerId);
    }
}
