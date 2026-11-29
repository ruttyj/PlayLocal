// The first schema: guest players, rooms and their members, matches as seed + command log with
// periodic snapshots, and per-game stats (PLAN §1c).
//
// Beyond the plan's column list: rooms.version (goes up on every change, so clients can order room
// snapshots), room_members.ready, and matches.seats_json (which player sat in which seat, so a
// match replays and reports results after the room's members change).

export function up(db) {
    db.exec(`
        CREATE TABLE players (
            id           TEXT PRIMARY KEY,
            display_name TEXT NOT NULL,
            token_hash   TEXT NOT NULL,
            created_at   TEXT NOT NULL,
            last_seen    TEXT NOT NULL
        );

        CREATE TABLE rooms (
            id             TEXT PRIMARY KEY,
            code           TEXT NOT NULL,
            host_player_id TEXT NOT NULL REFERENCES players(id),
            game_id        TEXT NOT NULL,
            options_json   TEXT NOT NULL,
            status         TEXT NOT NULL,
            version        INTEGER NOT NULL DEFAULT 0,
            created_at     TEXT NOT NULL,
            updated_at     TEXT NOT NULL
        );
        -- A code is only unique among rooms still in use, so codes can come round again.
        CREATE UNIQUE INDEX rooms_open_code ON rooms(code) WHERE status <> 'closed';
        CREATE INDEX rooms_status ON rooms(status, updated_at);

        CREATE TABLE room_members (
            room_id   TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
            player_id TEXT NOT NULL REFERENCES players(id),
            seat      INTEGER NOT NULL,
            role      TEXT NOT NULL,
            ready     INTEGER NOT NULL DEFAULT 0,
            joined_at TEXT NOT NULL,
            PRIMARY KEY (room_id, player_id),
            UNIQUE (room_id, seat)
        );
        CREATE INDEX room_members_player ON room_members(player_id);

        CREATE TABLE matches (
            id           TEXT PRIMARY KEY,
            room_id      TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
            game_id      TEXT NOT NULL,
            game_version TEXT NOT NULL,
            seed         TEXT NOT NULL,
            options_json TEXT NOT NULL,
            seats_json   TEXT NOT NULL,
            status       TEXT NOT NULL,
            started_at   TEXT NOT NULL,
            ended_at     TEXT,
            outcome_json TEXT
        );
        CREATE INDEX matches_room ON matches(room_id, started_at);
        CREATE INDEX matches_status ON matches(status);

        CREATE TABLE match_commands (
            match_id     TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
            seq          INTEGER NOT NULL,
            player_id    TEXT NOT NULL,
            command_json TEXT NOT NULL,
            created_at   TEXT NOT NULL,
            PRIMARY KEY (match_id, seq)
        );

        CREATE TABLE match_snapshots (
            match_id   TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
            seq        INTEGER NOT NULL,
            state_json TEXT NOT NULL,
            PRIMARY KEY (match_id, seq)
        );

        CREATE TABLE stats (
            player_id TEXT NOT NULL REFERENCES players(id),
            game_id   TEXT NOT NULL,
            played    INTEGER NOT NULL DEFAULT 0,
            won       INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY (player_id, game_id)
        );
    `);
}
