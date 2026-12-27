// Presets: a game's options a player saved under a name, to pick again in a later lobby. They
// belong to the player, not to a room, so they outlive the rooms they were saved in.

export function up(db) {
    db.exec(`
        CREATE TABLE presets (
            id           TEXT PRIMARY KEY,
            player_id    TEXT NOT NULL REFERENCES players(id),
            game_id      TEXT NOT NULL,
            name         TEXT NOT NULL,
            options_json TEXT NOT NULL,
            UNIQUE (player_id, game_id, name)
        );
    `);
}
