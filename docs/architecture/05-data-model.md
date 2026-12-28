# 5. Data model and persistence

The server keeps everything in one SQLite file, `DATA_DIR/play.db`, through one `better-sqlite3` connection (`database/Database.js`). The connection runs in WAL mode with `synchronous = NORMAL`, and foreign keys are on.

Some state lives outside the database:

| In memory | Why it isn't stored |
|---|---|
| Live `GameRuntime`s (`MatchService`'s `live` map) | a cache: rebuilt from the database by replay whenever it is missing |
| Presence (`PresenceService`) | "online", and since when someone has been away, are facts about open sockets, which a restart closes anyway |
| Voice sessions (`VoiceService`) | a voice session is a peer connection between open sockets, which a restart closes anyway |
| Resume codes (`IdentityService`) | each signs a device in as a guest, mostly with that guest's own cookie, whose token the database never sees; a restart only costs making a new one |
| Room sequence numbers (`RoomChannels`) | tied to the boot's epoch; a new epoch makes every client resync |

## Entity-relationship diagram

```mermaid
erDiagram
    players ||--o{ rooms : "hosts (host_player_id)"
    players ||--o{ room_members : "sits in"
    rooms ||--o{ room_members : "has"
    rooms ||--o{ matches : "plays"
    matches ||--o{ match_commands : "accepted commands"
    matches ||--o{ match_snapshots : "periodic saves"
    players ||--o{ stats : "per game"
    players ||--o{ presets : "saves"

    players {
        TEXT id PK
        TEXT display_name
        TEXT token_hash "sha256 of the cookie token"
        TEXT created_at
        TEXT last_seen
    }
    rooms {
        TEXT id PK
        TEXT code "unique among non-closed rooms"
        TEXT host_player_id FK
        TEXT game_id
        TEXT options_json
        TEXT status "lobby | playing | finished | closed"
        INTEGER version "+1 per room action that changed something"
        INTEGER voice_enabled "null follows the game, else the host's 0 or 1"
        TEXT created_at
        TEXT updated_at
    }
    room_members {
        TEXT room_id PK,FK
        TEXT player_id PK,FK
        INTEGER seat "unique per room, the player id inside a match"
        TEXT role "host | player"
        INTEGER ready
        INTEGER voice_muted "host muted them in voice chat"
        TEXT joined_at
    }
    matches {
        TEXT id PK
        TEXT room_id FK
        TEXT game_id
        TEXT game_version
        TEXT seed
        TEXT options_json
        TEXT seats_json "[{ seat, playerId, formerPlayerIds? }]"
        TEXT status "active | finished | abandoned"
        TEXT started_at
        TEXT ended_at
        TEXT outcome_json "{ winners, scores?, reason? }"
    }
    match_commands {
        TEXT match_id PK,FK
        INTEGER seq PK "1, 2, 3 ..."
        TEXT player_id "the guest id who sent it"
        TEXT command_json "as the runtime accepted it (playerId = seat)"
        TEXT created_at
    }
    match_snapshots {
        TEXT match_id PK,FK
        INTEGER seq PK
        TEXT state_json "GameRuntime.save() at seq"
    }
    stats {
        TEXT player_id PK,FK
        TEXT game_id PK
        INTEGER played
        INTEGER won
    }
    presets {
        TEXT id PK
        TEXT player_id FK
        TEXT game_id
        TEXT name "unique per player and game"
        TEXT options_json "some or all of the game's options"
    }
```

Indexes: `rooms_open_code` (a *partial* unique index on `code WHERE status <> 'closed'`, so codes can come round again), `rooms_status (status, updated_at)` for the sweep, `room_members_player`, `matches_room (room_id, started_at)` and `matches_status`.

Notes on the design:

- **Players are guests.** No email or password; a player is a display name plus a token hash.
- **Presets follow the name.** The tunnel's address changes with every hosting and the cookie stays behind, so a new guest gets copies of the presets that guests of the same name saved. The originals are never changed.
- **`seats_json` on the match** records who sits where, so a match replays and reports results correctly even after the room's members change. When another guest takes over a seat, it names them and keeps who had it before in `formerPlayerIds`.
- **`rooms.version`** lets clients order room snapshots.
- **Closed rooms and finished matches are kept** as history.

## Event-sourced matches

The schema knows nothing about any game. A match is:

```mermaid
flowchart LR
    M["matches row<br/>game_id, game_version,<br/>seed, options, seats"] --> R["GameRuntime.create<br/>(same deal, same shuffles)"]
    C["match_commands<br/>seq 1..n, in order"] --> P["dispatch each"]
    R --> P --> L["live runtime =<br/>the match as it stands"]
```

This gives:

- **Restart survival.** At boot, `MatchesProvider` replays every active match. Players reconnect and carry on.
- **Recovery from bugs.** If a game rule throws mid-dispatch, or a transaction rolls back after the runtime changed, `MatchService` drops the runtime and the next use replays from what was committed.
- **Game-agnostic storage.** A new game needs no schema change.
- **Full history.** A finished match can be replayed command by command.

The price is that **a rules change must bump the game's `version`**. `GameRuntime.load` refuses a save of another version, and `rebuildActive` abandons such matches (outcome `{ winners: [], reason: 'replay_failed' }`) and sends their rooms back to the lobby.

### Writing a command

All of this happens inside the room action's transaction:

```mermaid
sequenceDiagram
    participant MS as MatchService.dispatch
    participant RT as GameRuntime
    participant MC as match_commands
    participant SN as match_snapshots
    participant MA as matches / stats / rooms

    MS->>RT: dispatch({ ...command, playerId: seat })
    RT-->>MS: { ok: true, events }
    MS->>MS: commandCount += 1, register onRollback(forget runtime)
    MS->>MC: INSERT (match_id, seq = commandCount, player_id, command_json)
    opt commandCount % SNAPSHOT_EVERY == 0
        MS->>SN: INSERT (match_id, seq, runtime.save())
    end
    opt runtime.outcome() != null
        MS->>MA: matches.status = finished, outcome, ended_at
        MS->>MA: stats.recordResult per seat (played + 1, won + 1 for winners)
        MS->>MA: rooms.status = finished
    end
```

### Match status

```mermaid
stateDiagram-v2
    [*] --> active : start / rematch
    active --> finished : outcome() != null
    active --> abandoned : player left or kicked,<br/>returnToLobby, room closed,<br/>or won't replay at boot
    finished --> [*]
    abandoned --> [*]
```

A room has at most one `active` match. The latest match (active or finished) is what the room's `match` summary and the results screen show.

## Snapshots

Every `SNAPSHOT_EVERY` commands (default 50), `MatchService` writes `runtime.save()` to `match_snapshots`. Rebuilding reads the latest snapshot and only the commands after it.

**These aren't state snapshots.** Core's state holds class instances and the live RNG, with no serialise/restore, so a snapshot is a `save()`: the seed and every command so far. Rebuilding is still a full replay from the seed. The snapshot only saves reading the earlier `match_commands` rows. True state snapshots would need core to grow serialise and restore.

## Repositories

```mermaid
classDiagram
    class TableRepository {
        +database
        +spec
        +get(key) record
        +select(whereSql, ...params) records
        +insert(record) record
        +update(key, changes) record
        +delete(key)
        +toRecord(row) record
    }
    TableRepository <|-- PlayerRepository
    TableRepository <|-- RoomRepository
    TableRepository <|-- RoomMemberRepository
    TableRepository <|-- MatchRepository
    TableRepository <|-- MatchCommandRepository
    TableRepository <|-- MatchSnapshotRepository
    TableRepository <|-- StatsRepository

    class RoomRepository {
        +findOpenByCode(code)
        +listOpen()
        +listOpenForPlayer(playerId)
        +countOpenHostedBy(playerId)
        +listOpenIdleSince(updatedBefore)
    }
    class RoomMemberRepository {
        +listByRoom(roomId)
    }
    class MatchRepository {
        +findLatestForRoom(roomId)
        +findActiveForRoom(roomId)
        +listActive()
    }
    class MatchCommandRepository {
        +listAfter(matchId, afterSeq)
    }
    class MatchSnapshotRepository {
        +findLatest(matchId)
    }
    class StatsRepository {
        +recordResult(playerId, gameId, didWin)
        +listForPlayer(playerId)
    }
```

`TableRepository` is generic, driven by a spec:

```js
{
    table: 'rooms',
    key: ['id'],
    fields: [
        { field: 'id', column: 'id' },
        { field: 'options', column: 'options_json', type: 'json' },   // JSON text
        { field: 'ready', column: 'ready', type: 'boolean' },         // 0 / 1
    ],
}
```

Records are plain camelCase objects, and rows are what SQLite holds. **Every column name in the SQL comes from the spec, never from a request**, and prepared statements are cached per changed field set and per WHERE clause. `createRepositories(database)` returns one of each, keyed `players`, `rooms`, `members`, `matches`, `matchCommands`, `matchSnapshots` and `stats`.

`Database.transaction(fn)` wraps better-sqlite3's synchronous transactions: `fn` must not await, a throw rolls everything back, and a nested transaction becomes a savepoint.

## Migrations and backups

```mermaid
flowchart TD
    O["Database.open(dataDir)"] --> W["WAL, synchronous NORMAL"]
    W --> P{"pending migrations?"}
    P -- no --> FK["foreign_keys = ON"]
    P -- yes --> D{"database holds data?"}
    D -- yes --> S["copy to backups/<br/>pre-migration-from-to-time.db"]
    D -- no --> M
    S --> M["for each pending migration, in version order:<br/>BEGIN IMMEDIATE, up(db),<br/>foreign_key_check,<br/>record in schema_migrations, COMMIT"]
    M --> FK
    M -- "a migration fails" --> X["roll it back, skip the rest,<br/>close the file, throw"]
```

- Migrations are numbered files in `database/migrations/` (listed in `index.js`), each `{ version, name, up(db) }`. Today there are four: `0001_initial`, `0002_voice`, `0003_presets` and `0004_namesake_presets`.
- Each runs in its own write transaction (`BEGIN IMMEDIATE`, so two server processes on the same `DATA_DIR` can't both apply it) and is recorded by that same transaction.
- A database **newer** than the migration list is refused.
- Before migrating a database that holds data, a copy goes to `DATA_DIR/backups/`. A desktop user never takes a backup by hand, so this copy is the way back.
- `npm run backup -w @play/server` takes an online backup (`DATA_DIR/backups/play-<timestamp>.db`), safe while the server runs.
