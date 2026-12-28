// Gives every guest copies of the presets saved by other guests of the same name. Until now someone
// who came back on a new tunnel address was a new guest without their decks (new guests get them in
// PresetService.copyFromNamesakes). Nothing is changed or deleted: a guest's own preset of a name
// stays, and otherwise the guest who was here last has the one that counts.

export function up(db) {
    db.exec(`
        INSERT OR IGNORE INTO presets (id, player_id, game_id, name, options_json)
        SELECT lower(hex(randomblob(16))), players.id, presets.game_id, presets.name, presets.options_json
        FROM players
        JOIN players AS namesakes ON namesakes.display_name = players.display_name COLLATE NOCASE
            AND namesakes.id <> players.id
        JOIN presets ON presets.player_id = namesakes.id
        ORDER BY namesakes.last_seen DESC;
    `);
}
