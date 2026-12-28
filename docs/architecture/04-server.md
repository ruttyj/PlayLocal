# 4. Server: `apps/server`

The server hosts rooms and matches for one group of friends. It is a single Node process: Express 5 for HTTP, `ws` for the realtime WebSocket, and `better-sqlite3` for storage. It talks to games only through `GameRuntime` and each game's `GameDefinition`.

## Source layout

```
apps/server/src/
  index.js              entry point: loadConfig, createServer, listen, signal handlers
  app.js                createServer(config, options): builds the App container from providers
  config/config.js      every setting, read once from env vars at boot (throws on bad values)
  providers/            the composition root: App (container), BaseProvider, one provider per area
  actions/              room actions: registry, AccessPolicy, RoomActionRunner, RoomUnitOfWork
  services/             RoomService, MatchService, IdentityService, PresenceService, PresetService
  realtime/             RealtimeServer, RoomChannels, SocketHandlerRegistry, handlers/
  http/                 controllers/ (one per route group) and middleware.js
  repositories/         TableRepository (generic) and one repository per table
  database/             Database (the connection), migrate.js, migrations/, backup.js
  games/                GameRegistry, registeredGames.js, gameOptions.js
  scheduler/            RoomSweeper (closes stale rooms)
  domain/errors.js      ActionError: an error with an HTTP status and a protocol error code
  lib/                  cookies, rate limiter, client address, public URL, random ids
```

## Layered view

```mermaid
flowchart TB
    subgraph Entry["Entry points"]
        HTTP["HTTP controllers<br/>(Express routers)"]
        WS["RealtimeServer<br/>+ socket handlers"]
        Sched["RoomSweeper<br/>(setInterval)"]
        Boot["MatchesProvider.boot<br/>(rebuild matches)"]
    end

    subgraph App["Application"]
        Runner["RoomActionRunner"]
        UoW["RoomUnitOfWork"]
        Access["AccessPolicy"]
        Actions["room actions<br/>(ActionRegistry)"]
        Channels["RoomChannels"]
    end

    subgraph Domain["Domain services"]
        Rooms["RoomService"]
        Matches["MatchService"]
        Identity["IdentityService"]
        Presence["PresenceService<br/>(in memory)"]
        Games["GameRegistry"]
    end

    subgraph Infra["Infrastructure"]
        Repos["Repositories"]
        DB["Database (SQLite)"]
        Runtime["GameRuntime<br/>(@play/core)"]
    end

    HTTP --> Runner
    WS --> Runner
    WS --> Channels
    Sched --> Runner
    Boot --> Runner
    Runner --> UoW
    Runner --> Access
    Runner --> Actions
    Runner -- "after commit" --> Channels
    Actions --> Rooms
    Rooms --> Matches
    Rooms --> UoW
    Matches --> UoW
    Matches --> Runtime
    Matches --> Games
    Rooms --> Games
    Channels --> Rooms
    Channels --> Matches
    Channels --> Presence
    UoW --> Repos
    Matches --> Repos
    Identity --> Repos
    Repos --> DB
    HTTP --> Identity
    WS --> Identity
```

Rules of the layering:

- **Every write to a room goes through `RoomActionRunner`**, whichever entry point it comes from.
- **Services hold the rules** (`RoomService` for rooms, `MatchService` for matches). The action registry only says who may run what, and in which room status.
- **Only `MatchService` touches `GameRuntime`.** Nothing else in the server knows a game exists beyond its definition's metadata.
- **`RoomChannels` publishes only after commit**, so a client never sees a change that was rolled back.

## The composition root: providers and the `App` container

`createServer(config, options)` builds an `App` container, adds the providers, and starts them. There's no DI framework: it is about 100 lines in `providers/App.js`.

```mermaid
classDiagram
    direction LR
    class App {
        +config
        +options
        -providers[]
        -parts Map
        +addProvider(provider)
        +register(name, factory)
        +get(name) part
        +start()
        +close() Promise
    }
    class BaseProvider {
        +register(app)
        +boot(app)
        +shutdown(app)
    }
    App o-- BaseProvider
    BaseProvider <|-- ConfigProvider
    BaseProvider <|-- DatabaseProvider
    BaseProvider <|-- IdentityProvider
    BaseProvider <|-- GameRegistryProvider
    BaseProvider <|-- RoomsProvider
    BaseProvider <|-- MatchesProvider
    BaseProvider <|-- HttpProvider
    BaseProvider <|-- RealtimeProvider
    BaseProvider <|-- SchedulerProvider
```

- `register(name, factory)` records a factory. Parts are **built lazily on the first `get(name)`** and cached, so a provider can ask for a part another provider registers later. A part that asks for itself while being built throws "Dependency cycle".
- `start()` calls every provider's `register`, then every provider's `boot`, in list order.
- `close()` calls `shutdown` in **reverse** order, awaiting each one that returns a promise.

| Provider | Registers | Boot | Shutdown |
|---|---|---|---|
| `ConfigProvider` | `config`, `logger`, `now`, `publicUrl` | | |
| `DatabaseProvider` | `database` (opens `play.db`, runs migrations), `repositories` | | closes the database |
| `IdentityProvider` | `identityService` | | |
| `GameRegistryProvider` | `gameRegistry` (from `gamesToHost`) | | |
| `RoomsProvider` | `presenceService`, `presetService`, `roomService`, `roomActions`, `roomActionRunner` | | |
| `MatchesProvider` | `matchService` | **rebuilds every active match** by replay; abandons ones that won't replay | |
| `HttpProvider` | the controllers, `expressApp`, `httpServer` | | stops accepting, lets in-flight requests finish (5 s grace) |
| `RealtimeProvider` | `roomChannels`, `socketHandlers`, `realtimeServer` | attaches to `httpServer` | closes every socket |
| `SchedulerProvider` | `roomSweeper` | starts the 10-minute sweep timer | clears it |

Boot order matters: matches are rebuilt **before** the realtime endpoint accepts sockets, and the sweep starts last. Shutdown runs the other way: stop the sweep, close the sockets, close HTTP, and close the database last.

`createServer` options are test seams: `logger`, `now`, `games`, `epoch`, `database` (for example `Database.openInMemory()`), and `newSeed`.

## Room actions: one path for every change

### Components

```mermaid
classDiagram
    direction LR
    class RoomActionRunner {
        +runAction(name, request) Response
        +runHandler(handler, request) Response
        -runInTransaction(work, handler, roomId, body)
        -publish(work)
    }
    class RoomUnitOfWork {
        +caller
        +room
        +matchUpdates[]
        +removedPlayerIds[]
        +loadRoom(roomId)
        +insertRoom(fields)
        +updateRoom(changes)
        +requireStatus(statuses)
        +listMembers()
        +findCallerMember()
        +getMember(playerId)
        +addMember(fields)
        +updateMember(playerId, changes)
        +removeMember(playerId)
        +queueMatchUpdate(matchId, events)
        +onRollback(hook)
        +finish()
        +hasChanges bool
        +rolledBack()
    }
    class AccessPolicy {
        +isHost(work) bool
        +check(work, access)
    }
    class ActionRegistry {
        +add(name, handler)
        +get(name)
        +names()
    }
    class RoomActionHandler {
        <<object>>
        +access: anyone|member|host|system
        +allowedStatuses: string[]|null
        +createsRoom?: bool
        +handle(work, body) extra
    }
    RoomActionRunner --> ActionRegistry
    RoomActionRunner --> AccessPolicy
    RoomActionRunner ..> RoomUnitOfWork : creates one per action
    ActionRegistry o-- RoomActionHandler
    RoomActionRunner ..> RoomChannels : publish after commit
```

### The action table (`actions/roomActions.js`)

| Action | Access | Allowed room statuses | RoomService method |
|---|---|---|---|
| `create` | anyone | (no room yet) | `create` |
| `join` | anyone (the code is the secret) | lobby, playing, finished (a returning member may "join" in any status; a newcomer only in the lobby) | `join` |
| `takeSeat` | anyone (the code is the secret) | playing, finished | `takeSeat` |
| `leave` | member | lobby, playing, finished | `leave` |
| `kick` | host | lobby, playing, finished | `kick` |
| `setGame` | host | lobby | `setGame` |
| `setOptions` | host | lobby | `setOptions` |
| `ready` | member | lobby | `setReady` |
| `start` | host | lobby | `start` |
| `rematch` | host | finished | `rematch` |
| `returnToLobby` | host | playing, finished | `returnToLobby` |
| `command` | member | playing | `sendCommand` (to `MatchService.dispatch`) |
| `setVoice` | host | lobby, playing, finished | `setVoice` (`enabled: true \| false \| null`; `false` ends every voice session) |
| `voiceMute` / `voiceUnmute` | host | lobby, playing, finished | `setVoiceMute` (not on the host themselves) |
| *close* (sweep) | system | lobby, playing, finished | `close` |
| *abandon* (boot) | system | playing | `abandonMatch('replay_failed')` |

The last two aren't in the registry, so no client can call them. The server runs them with `runner.runHandler(handler, { caller: SYSTEM_CALLER, ... })`.

**Access levels:** `anyone` is any identified guest. `member` means the caller is in the room. `host` means the room's host, or the server host (who may moderate any room). `system` is the server itself, with no check. An unknown level throws, so a typo can't silently let everyone in.

### Lifecycle of one room action

```mermaid
sequenceDiagram
    autonumber
    participant C as Caller (HTTP or socket)
    participant R as RoomActionRunner
    participant V as validateActionBody
    participant DB as Database.transaction
    participant W as RoomUnitOfWork
    participant AP as AccessPolicy
    participant H as handler.handle (RoomService)
    participant CH as RoomChannels

    C->>R: runAction(name, { caller, roomId, body })
    R->>R: actions.get(name) (404 unknown_action)
    R->>V: validateActionBody(name, body)
    V-->>R: cleaned body (or 400)
    R->>W: new RoomUnitOfWork({ repositories, caller, now })
    R->>DB: transaction(...)
    activate DB
    DB->>W: loadRoom(roomId) (404 room_not_found)
    DB->>AP: check(work, handler.access) (403)
    DB->>W: requireStatus(handler.allowedStatuses) (409)
    DB->>H: handle(work, body)
    H->>W: updateRoom / addMember / queueMatchUpdate ...
    DB->>W: finish(): version + 1, updated_at
    deactivate DB
    alt ActionError thrown
        R->>W: rolledBack() runs the onRollback hooks
        R-->>C: { status, body: ErrorBody }
    else committed
        R->>CH: removePlayers, publishRoom, publishMatch per update,<br/>forgetRoom if closed
        R-->>C: { status: 200, body: { room, ...extra } }
    end
```

Details worth knowing:

- **`updateRoom` writes only fields that changed**, and `finish()` bumps `rooms.version` once per action, only if something changed. Clients use `version` to order room snapshots.
- **In-memory state is undone with the transaction.** `MatchService` changes the live `GameRuntime` before the database commit, so it registers `work.onRollback(...)` to forget that runtime. The next use replays from what was committed. Memory and the database never disagree.
- **Publishing can't fail the action.** A publish error is logged rather than returned, because the change took effect and the client would otherwise retry it.
- `ActionError` (in `domain/errors.js`) carries an HTTP status, a protocol `ERROR_CODE`, a message and optional details. Anything else that's thrown is a bug: it rolls back and becomes a logged 500 (HTTP) or an `internal` error message (socket).

## Rooms

### Room status state machine

```mermaid
stateDiagram-v2
    [*] --> lobby : create (creator is host, seat 1)
    lobby --> lobby : join / leave / kick / setGame /<br/>setOptions / ready
    lobby --> playing : start (player count OK,<br/>everyone but the host ready)
    playing --> finished : a command ends the match<br/>(outcome recorded, stats updated)
    playing --> lobby : returnToLobby / leave / kick /<br/>abandon (match abandoned)
    finished --> playing : rematch
    finished --> lobby : returnToLobby / leave / kick
    lobby --> closed : last member leaves / stale sweep
    playing --> closed : last member leaves / stale sweep
    finished --> closed : last member leaves / stale sweep
    closed --> [*]
```

Rules in `RoomService`:

- **create**: a guest may host at most `MAX_ROOMS_HOSTED_PER_GUEST` (3) open rooms, unless `ALLOW_GUEST_ROOMS=false`, in which case only the server host may create rooms. The room gets an unused code of `ROOM_CODE_LENGTH` characters (default 4, set in the desktop launcher's Settings; no 0/O/1/I/L), the chosen or default game, and validated options.
- **join**: the code must match and the room must not be closed. A member re-joining changes nothing, in any status. A newcomer gets the lowest free seat, only in the lobby, and only while the room has fewer than 8 members. Outside the lobby the refusal lists the seats whose players are away (`awaySeats`), since one of them may be the caller's.
- **takeSeat**: the way back into a match for a player whose browser lost its sign-in, such as when the tunnel's address changed. The code must match, and the seat's player must have been away for `SEAT_FREE_AFTER_MS` (30 seconds), counted from when they took the seat if that is later. The caller gets the seat with its role, host mute and match cards. The code is all this asks for, so the old guest's sign-in stays theirs: it would open their other rooms and saved options too. In the lobby a new guest just joins.
- **leave / kick**: any match on is abandoned (it can't go on without that player), the room goes back to the lobby, an empty room closes, and a leaving host hands over to the lowest seat.
- **setGame / setOptions**: reset everyone's ready flag.
- **start**: the game must take this many players, and everyone but the host must be ready.
- **close**: abandons any match, forgets the latest runtime, removes every member, and sets `closed`. A closed room stays in the database as history.

`PresenceService` keeps, in memory only, who has at least one socket subscribed to each room, and when each player's last one went. After a restart everyone is offline until they reconnect, which is the truth, and counts as away since the server started.

`RoomSweeper` runs every 10 minutes and closes rooms that haven't changed for `STALE_ROOM_HOURS` (default 24) and have nobody online. Each close runs as a system room action, so subscribers are told just as for any other change.

## Matches: `MatchService`

```mermaid
classDiagram
    class MatchService {
        -Map live  matchId to LiveMatch
        +start(work) match
        +dispatch(work, member, command) seq
        +abandonActive(work, reason)
        +forgetLatest(work)
        +moveSeat(work, seat, playerId)
        +hasLostSeat(roomId, playerId) bool
        +viewFor(matchId, seat, events) MatchUpdate|null
        +summaryOf(match) MatchSummary
        +seatsOf(matchId) Map
        +latestForRoom(roomId)
        +rebuildActive(abandonRoom) counts
        +forgetLiveMatches()
    }
    class LiveMatch {
        <<object>>
        +GameRuntime runtime
        +GameDefinition definition
        +number commandCount
    }
    MatchService o-- LiveMatch
    LiveMatch --> GameRuntime
```

- **start**: resolves the room's options against the definition (409 `bad_options`), forgets the previous match's runtime, creates a `GameRuntime` with the members' **seat numbers** as player ids and a fresh random seed, inserts the `matches` row (game, version, seed, options, seats), keeps the runtime live, sets the room to `playing`, and queues an empty match update.
- **dispatch**: finds the active match, sets `command.playerId` to the sender's seat (a client that sends its own `playerId` is refused by the protocol validation), and calls `runtime.dispatch`.
  - refused: throws 422 `command_refused` with the game's error in `gameError`.
  - accepted: increments `commandCount`, inserts a `match_commands` row, writes a snapshot every `SNAPSHOT_EVERY` commands, and if `outcome()` is now non-null, finishes the match (status, outcome, per-player stats, room `finished`). Then it queues the match update with the unredacted events.
  - a game rule that **throws** may already have changed the live state, so the runtime is forgotten and the next use replays from committed commands.
- **moveSeat** gives a seat of the room's latest match to another guest. Commands name seats, so the game doesn't notice and a replay stays the same. The match remembers who had the seat before, which is how `hasLostSeat` can tell their old device that the seat moved.
- **viewFor(matchId, seat, events)** builds the protocol `MatchUpdate` for one seat: `definition.redactEvents(events, seat)`, `view(seat)`, `legalActions(seat)`, `legalMoves(seat)` (with `playerId` stripped from each command), `outcome` and `commandCount`.
- **rebuildActive**, at boot, replays every active match. One that won't replay (its game is gone or its version changed) is abandoned and its room sent back to the lobby, so the room stays usable.

```mermaid
sequenceDiagram
    participant MS as MatchService
    participant Live as live Map
    participant Snap as match_snapshots
    participant Cmd as match_commands
    participant RT as GameRuntime

    MS->>Live: get(matchId)
    alt cached
        Live-->>MS: LiveMatch
    else not cached (boot, or forgotten after a rollback / throw)
        MS->>Snap: findLatest(matchId)
        Snap-->>MS: save() at seq N (or none, so seq 0 from the matches row)
        MS->>Cmd: listAfter(matchId, N)
        Cmd-->>MS: commands N+1..
        MS->>RT: GameRuntime.load(definition, { ...save, commands })
        RT-->>MS: runtime (or throw: won't replay)
        MS->>Live: set(matchId, { runtime, definition, commandCount })
    end
```

## Realtime

### Components

```mermaid
classDiagram
    direction LR
    class RealtimeServer {
        +attach(httpServer)
        +close()
        +receive(socket, raw)
        +disconnect(socket)
        -handleUpgrade(request, socket, head)
        -checkHeartbeats()
    }
    class SocketHandlerRegistry {
        +get(type) handler
    }
    class RoomChannels {
        +epoch
        -Map subscribers  roomId to Set of sockets
        -Map seqs  roomId to last seq
        +subscribe(socket, roomId, position)
        +unsubscribe(socket, roomId)
        +unsubscribeAll(socket)
        +publishRoom(roomId)
        +publishMatch(roomId, matchId, events)
        +removePlayers(roomId, playerIds)
        +forgetRoom(roomId)
    }
    RealtimeServer --> SocketHandlerRegistry
    RealtimeServer --> RoomChannels
    SocketHandlerRegistry o-- PingHandler
    SocketHandlerRegistry o-- SubscribeHandler
    SocketHandlerRegistry o-- UnsubscribeHandler
    SocketHandlerRegistry o-- ActionHandler
    SocketHandlerRegistry o-- CommandHandler
    SocketHandlerRegistry o-- VoiceJoinHandler
    SocketHandlerRegistry o-- VoiceLeaveHandler
    SocketHandlerRegistry o-- VoiceSignalHandler
    VoiceJoinHandler --> VoiceService
    VoiceSignalHandler --> VoiceService
    RoomChannels --> VoiceService
    SubscribeHandler --> RoomChannels
    UnsubscribeHandler --> RoomChannels
    ActionHandler --> RoomActionRunner
    CommandHandler --> RoomActionRunner
```

### Connecting

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant RS as RealtimeServer
    participant ID as IdentityService

    B->>RS: HTTP Upgrade /api/realtime (Origin, Cookie)
    RS->>RS: path == /api/realtime? else destroy
    RS->>RS: Origin is this Host or the public URL? else 403 forbidden_origin
    RS->>ID: identify(cookie header)
    ID-->>RS: caller, or null (401 unauthenticated)
    RS->>RS: under per-player (5) and per-address (40) socket limits? else 429
    RS->>B: 101 Switching Protocols
    RS->>B: { type: 'welcome', epoch, playerId }
    loop every 30 s (heartbeat)
        RS->>B: ws ping
        B-->>RS: pong (or the socket is terminated)
    end
```

Every incoming message is size-capped (16 KiB, by `ws`), rate-limited per socket (40 per 10 s by default), parsed, checked with `validateClientMessage`, and handed to the handler for its type. A handler that throws becomes an `error { code: 'internal' }` message.

### Room channels: epoch and seq

Every `room` and `match` message carries the server's **epoch** (random per boot) and the room's **seq**, which goes up by one for each published message. On subscribe the client sends the epoch and seq it last saw:

```mermaid
sequenceDiagram
    participant C as Client
    participant CH as RoomChannels

    C->>CH: subscribe { roomId, epoch, lastSeq }
    CH->>CH: member of the room? else error 403 not_member,<br/>or seat_moved when another device took over their seat
    CH-->>C: subscribed { roomId, epoch, seq }
    alt epoch differs, or lastSeq != current seq
        CH-->>C: resync { roomId }
    end
    CH-->>C: room { epoch, seq, room }  (snapshot)
    opt room is playing or finished, and caller has a seat
        CH-->>C: match { epoch, seq, match }  (snapshot for their seat)
    end
    opt first socket of this player in the room
        CH->>CH: presence.add, so publishRoom (shows online)
    end
```

Missed messages are **never replayed**: the snapshot is the state. A room keeps its seq while open even with nobody subscribed (dropping it would restart the numbers, and a returning client could match an old seq and miss its resync). `forgetRoom` drops it once the room is closed.

**Fan-out.** `publishRoom` sends the same `RoomView` to every subscriber. `publishMatch` sends each **seated** subscriber their own `MatchUpdate`, built by `MatchService.viewFor(matchId, seat, events)`, so each seat gets its own view and its own redacted events.

### Voice chat

The server never carries audio. Phones talk peer to peer over WebRTC (a full mesh, at most 8 phones), and the server only does three things:

- **Signaling.** `voiceSignal` forwards one offer or one answer between two sessions. ICE is not trickled: each side waits up to 3 seconds to gather candidates and sends them inside its SDP, so a connection costs two messages and stays far under the rate limit. Of each pair, the session with the smaller id makes the offer.
- **Who is in voice.** `VoiceService` keeps, in memory like presence, one session per player per room, tied to the socket that joined. `voiceJoin` (members only, and only while voice is on for the room) replaces any older session of that player, so a second tab or a reconnect takes over. A socket closing or unsubscribing, the player leaving or being kicked, the host turning voice off, and the room closing all end sessions. The list is published in `RoomView.voice.participants`.
- **Host mutes.** `voiceMute` sets `room_members.voice_muted`; it lasts until `voiceUnmute` or the player leaves. The server only records it: every phone drops that player's audio, and the muted phone sends silence.

`voiceSignal` checks that the sender holds a session on this socket and that `to` is another live session in the same room. Voice is on for a room when the host turned it on (`rooms.voice_enabled`), or, while the host hasn't chosen, when the game's web plugin says `voice: true`; the game flag lives only in the web client, so while `voice_enabled` is null the server accepts `voiceJoin` in any game and the client decides whether to offer it.

## Identity and security

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant IC as IdentityController
    participant IS as IdentityService
    participant DB as players table

    B->>IC: POST /api/identity { displayName }
    IC->>IS: register(displayName)
    IS->>IS: token = random, tokenHash = sha256(token)
    IS->>DB: INSERT players (id, display_name, token_hash)
    IC-->>B: Set-Cookie play_id = sign("<playerId>.<token>")<br/>httpOnly, SameSite=Lax, Secure over https
    Note over B,IS: Later requests
    B->>IS: Cookie play_id (via the identify middleware)
    IS->>IS: verify signature, split, hash token, compare
    IS-->>B: caller { playerId, displayName, isServerHost }
```

- **Guests** have no password. The identity cookie holds `<playerId>.<token>`, signed with `SESSION_SECRET` (generated and saved in `DATA_DIR` when unset). The database stores only the token's hash, so a forged or edited cookie fails, while a refresh or reconnect finds the same player.
- **The server host** proves itself with the **host token** made at boot. The launcher passes it as `HOST_TOKEN` and uses it as `Authorization: Bearer` for `/api/host/*`. The host's browser opens `/?hostToken=...`, and the client exchanges it (`POST /api/identity/host`) for a second cookie, `play_host`, bound to the player *and* the current token. That cookie stops working when the server restarts with a new token.
- **Another device of the same guest** signs in with a **resume code**, `<playerId>.<random>`, which the match screen shows as a QR code. `POST /api/identity/resume-code` makes one for the caller, and `IdentityService` keeps it in memory with the caller's own `play_id` value. `POST /api/identity/resume` spends it and sets that cookie on the new device, so both are signed in. A code works once, for 5 minutes, and a guest's new code replaces their last one. `play_host` is not passed on.
- **A guest who lost their sign-in** gets back in with a resume code from the server host (`POST /api/host/resume-code`, a button in the launcher), which works for 30 minutes. The database can't tell their old token, so spending the code gives them a new one: their old cookie stops working and their open sockets are closed. A code nobody uses changes nothing.
- **Boundary validation**: every HTTP body, room action body, realtime message and game command is checked by `@play/protocol` before reaching a service (size, depth, plain JSON, type names, limits). Game commands are then checked again by the game's own guards.
- **Origin check** on the WebSocket upgrade stops another site's page from opening a socket with the player's cookies.
- **Rate limits**: `POST` requests to `/api/identity` and below (30 per minute per address, counted together), realtime messages per socket, and open sockets per player and per address.
- **Trust proxy** defaults to loopback: `cloudflared` on the same machine is the only proxy whose `X-Forwarded-*` headers are believed, so `req.ip` and `req.secure` are right through the tunnel.
- **Errors reveal nothing**: unknown errors become a logged 500 with "Something went wrong". A room the caller isn't in answers 404, not 403, so room ids can't be probed.

## HTTP surface

The middleware order is in `HttpProvider.createExpressApp`:

```mermaid
flowchart TB
    A["/api/health (no body parsing, no identity)"] --> B["express.json (16 KiB limit) on /api"]
    B --> C["/api/host: requireHostToken (Bearer), HostController"]
    C --> D["identify: cookie to req.caller (or null)"]
    D --> E["/api/config, /api/games, /api/identity"]
    E --> F["/api/rooms, /api/presets, /api/voice: requireCaller"]
    F --> G["/api/*: 404 not_found"]
    G --> H["StaticController: apps/web/dist, SPA fallback"]
    H --> I["error handler: ActionError / 400 / 413 / 500"]
```

The route list is in [Protocol](06-protocol.md#http-api).

## Configuration

All settings are environment variables read once in `config/config.js`. A bad value throws at boot.

| Variable | Default | Meaning |
|---|---|---|
| `HOST` | `127.0.0.1` | listen address (`0.0.0.0` also opens it to the LAN) |
| `PORT` | `7100` | listen port (`0` picks a free one) |
| `DATA_DIR` | `apps/server/data` | `play.db`, backups and the session secret |
| `STATIC_DIR` | `apps/web/dist` | built web client to serve (skipped if missing) |
| `SESSION_SECRET` | generated, saved in `DATA_DIR` | signs identity cookies |
| `HOST_TOKEN` | random per boot | proves the launcher's user is the server host |
| `ALLOW_GUEST_ROOMS` | `true` | whether any guest may create rooms |
| `TRUST_PROXY` | `loopback` | Express `trust proxy` |
| `STALE_ROOM_HOURS` | `24` | idle hours before the sweep closes an empty room (`0` = never) |
| `SNAPSHOT_EVERY` | `50` | commands between match snapshots |
| `PUBLIC_URL` | unset | URL for invite links; the launcher sets it at runtime instead |
| `SHOW_EXAMPLE_GAMES` | `false` | also host Climb |
| `REALTIME_RATE_LIMIT` / `REALTIME_RATE_WINDOW_SECONDS` | `40` / `10` | per-socket message rate |
| `REALTIME_MAX_SOCKETS_PER_PLAYER` / `..._PER_ADDRESS` | `5` / `40` | open-socket caps |
| `VOICE_STUN_URLS` | `stun:stun.cloudflare.com:3478` | comma-separated STUN servers for voice chat; `none` for no STUN |
| `VOICE_TURN_URLS` | unset | comma-separated `turn:`/`turns:` relay URLs, for phones that can't connect directly (some cellular networks) |
| `VOICE_TURN_SECRET` | unset | shared secret for TURN REST credentials (coturn `use-auth-secret`): each player gets a 12-hour username and HMAC password |
| `VOICE_TURN_USERNAME` / `VOICE_TURN_CREDENTIAL` | unset | fixed TURN credentials instead of a secret (what the launcher's relay setting sets) |
