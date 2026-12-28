# 6. Protocol: `@play/protocol`

`packages/protocol` is the contract between the server and the web client. It is plain data and pure functions, so both sides import it without pulling in anything else.

| File | Contents |
|---|---|
| `constants.js` | paths, cookie names, `LIMITS`, `ROOM_CODE_ALPHABET`, `ROOM_STATUS`, `MATCH_STATUS`, `MEMBER_ROLE`, `ROOM_ACTION`, `CLIENT_MESSAGE`, `SERVER_MESSAGE`, `ERROR_CODE` |
| `validate.js` | `validateDisplayName`, `validateRoomCode`, `validateGameCommand`, `validateActionBody`, `validateClientMessage`, `isPlainObject`. Each returns `{ ok: true, value }` or `{ ok: false, error: { code, message } }` and never throws |
| `types.js` | JSDoc typedefs for everything on the wire (no runtime exports) |

The server runs the validators on **every** input. The client may run the same ones before sending, to give faster feedback.

## Transport overview

```mermaid
flowchart LR
    subgraph Client
        Q["React Query<br/>(HTTP)"]
        RC["RealtimeClient<br/>(one WebSocket)"]
    end
    subgraph Server
        H["HTTP /api/*"]
        W["WS /api/realtime"]
    end
    Q -- "identity, games, config,<br/>create / join room, my rooms" --> H
    RC -- "subscribe, action, command, ping" --> W
    W -- "welcome, subscribed, resync,<br/>room, match, removed, result, error, pong" --> RC
```

- **HTTP** is for things before or outside a room: picking a name, listing games, creating or joining a room, and fetching a snapshot.
- **The WebSocket** is for life inside a room: it carries room actions and game commands, and the server pushes `room` and `match` snapshots to everyone on every change.
- Room actions can be sent either way (`POST /api/rooms/:roomId/actions/:name` or the `action` message). Both go through `RoomActionRunner` and behave the same.

## HTTP API

| Method and path | Auth | Body | Answer |
|---|---|---|---|
| `GET /api/health` | none | | `{ ok: true, games }` |
| `GET /api/config` | none | | `ServerConfigView { publicUrl, allowGuestRooms }` |
| `GET /api/games` | none | | `GameSummary[]` |
| `GET /api/identity` | cookie | | `IdentityView` (401 without a name) |
| `POST /api/identity` | none (rate limited) | `{ displayName, hostToken? }` | `IdentityView`; sets `play_id` (and `play_host` with a good `hostToken`). Renames an existing caller |
| `POST /api/identity/host` | cookie (rate limited) | `{ hostToken }` | `IdentityView`; sets `play_host`. 403 bad token, 401 no name yet |
| `POST /api/identity/resume-code` | cookie (rate limited) | | `{ code }`: signs one other device in as the caller |
| `POST /api/identity/resume` | none (rate limited) | `{ code }` | 204; sets `play_id` to the guest the code is for. 404 `not_found` when it has expired, was used or never existed |
| `GET /api/rooms` | cookie | | `{ rooms }`: the caller's open rooms |
| `POST /api/rooms` | cookie | `{ gameId?, options? }` | `{ room }` (runs `create`) |
| `POST /api/rooms/join` | cookie | `{ code }` | `{ room }` (finds the open room by code, runs `join`). 409 `wrong_status` or `seat_moved` with `awaySeats` while a match is on or its results show |
| `POST /api/rooms/take-seat` | cookie | `{ code, seat }` | `{ room }` (finds the open room by code, runs `takeSeat`): the caller carries on in the seat of a player who is away |
| `GET /api/rooms/:roomId` | cookie, member or server host | | `{ room: RoomView }` (404 otherwise) |
| `GET /api/rooms/:roomId/match` | cookie, seated | | `{ match: MatchUpdate }` |
| `POST /api/rooms/:roomId/actions/:name` | cookie | action body | `{ room, ...extra }` |
| `GET /api/presets/:gameId` | cookie | | `{ presets: PresetView[] }`: the caller's saved options for the game |
| `POST /api/presets/:gameId` | cookie | `{ name, options }` | `{ presets }`. 409 `preset_name_taken` for a name the caller already uses for the game |
| `PATCH /api/presets/:gameId/:presetId` | cookie | `{ name?, options? }` | `{ presets }`: what is left out stays as it was (404 for anyone else's, 409 for a taken name) |
| `DELETE /api/presets/:gameId/:presetId` | cookie | | `{ presets }` (404 for anyone else's) |
| `GET /api/host/rooms` | `Bearer <host token>` | | `{ rooms: HostRoomSummary[] }` |
| `PUT /api/host/public-url` | `Bearer <host token>` | `{ publicUrl: string \| null }` | `{ publicUrl }` (origin only) |
| `POST /api/host/resume-code` | `Bearer <host token>` | `{ playerId }` | `{ code, lifetimeMs }`: a resume code for a guest who lost their sign-in. 404 `player_not_found` for an unknown guest |
| `GET /api/voice/ice-servers` | cookie | | `{ iceServers: IceServerView[] }` for voice chat: STUN, plus TURN with short-lived credentials when configured. `Cache-Control: no-store` |
| `GET /*` | none | | the built web client, with SPA fallback |

Errors always use the `ErrorBody` shape: `{ code, message, gameError?, awaySeats? }`.

## WebSocket messages

Endpoint: `ws(s)://<page host>/api/realtime`. It's relative to the page, so it works the same through the tunnel. The upgrade needs the identity cookie and an allowed `Origin`.

### Client to server (`CLIENT_MESSAGE`)

| Type | Fields | Answer |
|---|---|---|
| `ping` | | `pong` |
| `subscribe` | `roomId, epoch?, lastSeq?` | `subscribed`, maybe `resync`, then `room` (and `match`) |
| `unsubscribe` | `roomId` | none |
| `action` | `requestId, roomId, name, body?` | `result` |
| `command` | `requestId, roomId, command` | `result` |
| `voiceJoin` | `requestId, roomId` | `result` with `{ sessionId }`; the room's `voice.participants` then lists it |
| `voiceLeave` | `roomId` | none (the next `room` drops the session) |
| `voiceSignal` | `roomId, to, signal: { kind: offer\|answer, sdp }` | none; forwarded to the session `to` |

### Server to client (`SERVER_MESSAGE`)

| Type | Fields | Meaning |
|---|---|---|
| `welcome` | `epoch, playerId` | the socket is open |
| `pong` | | answer to `ping` |
| `subscribed` | `roomId, epoch, seq` | the socket now hears the room |
| `resync` | `roomId` | the client's position was stale: drop local state, use the snapshot that follows |
| `room` | `roomId, epoch, seq, room` | the room as it is now (`RoomView`) |
| `match` | `roomId, epoch, seq, match` | the match as this seat sees it (`MatchUpdate`) |
| `removed` | `roomId` | no longer hears the room (left, kicked, closed) |
| `result` | `requestId, ok, body? \| error?` | the answer to an `action`, `command` or `voiceJoin` |
| `voiceSignal` | `roomId, from, fromPlayerId, signal` | a voice chat offer or answer from another phone's session |
| `error` | `code, message, requestId?, roomId?` | a message the server couldn't take |

### Request/response over the socket

```mermaid
sequenceDiagram
    participant C as RealtimeClient
    participant S as Server
    participant O as Other subscribers

    C->>S: command { requestId: "r1", roomId, command }
    Note over S: RoomActionRunner: transaction, then publish
    S-->>C: room { seq: 41 }
    S-->>O: room { seq: 41 }
    S-->>C: match { seq: 42, match: own seat's view }
    S-->>O: match { seq: 42, match: their seat's view }
    S-->>C: result { requestId: "r1", ok: true, body: { room, seq } }
```

The publish goes out before the `result`, because the runner publishes once the transaction commits and before it returns. So the caller's own screen updates from the broadcast like everyone else's, and the `result` only resolves the promise (or shows the refusal).

A refused game command answers:

```json
{ "type": "result", "requestId": "r1", "ok": false,
  "error": { "code": "command_refused", "message": "It isn't your turn",
             "gameError": { "code": "NOT_YOUR_TURN", "message": "It isn't your turn" } } }
```

## Sequence numbers, epochs and resync

```mermaid
sequenceDiagram
    participant C as Client (roomStore)
    participant S as Server

    Note over C,S: normal operation
    S-->>C: room { epoch: E1, seq: 10 }
    S-->>C: match { epoch: E1, seq: 11 }
    Note over C: stores epoch E1, seq 11

    Note over C,S: phone sleeps, socket drops, server keeps publishing (seq 12, 13)
    C->>S: (reconnect) subscribe { roomId, epoch: E1, lastSeq: 11 }
    S-->>C: subscribed { epoch: E1, seq: 13 }
    S-->>C: resync (11 != 13)
    S-->>C: room { seq: 13 } snapshot
    S-->>C: match { seq: 13 } snapshot

    Note over C,S: server restarted, new epoch E2
    C->>S: subscribe { epoch: E1, lastSeq: 13 }
    S-->>C: subscribed { epoch: E2, seq: 0 }
    S-->>C: resync (epoch differs)
    S-->>C: room / match snapshots
```

Every message is a full snapshot, so the client never applies a diff to stale state. `resync` tells the client to drop anything it was animating from the old position.

## Wire types

```mermaid
classDiagram
    class IdentityView {
        +string playerId
        +string displayName
        +bool isServerHost
    }
    class GameSummary {
        +string id
        +string name
        +number|string version
        +number minPlayers
        +number maxPlayers
        +Object defaultOptions
    }
    class RoomView {
        +string id
        +string code
        +status lobby|playing|finished|closed
        +string gameId
        +Object options
        +string hostPlayerId
        +number version
        +MemberView[] members
        +MatchSummary|null match
        +VoiceView voice
    }
    class VoiceView {
        +bool|null enabled  the host's choice, null follows the game
        +participants  playerId and sessionId pairs
    }
    class MemberView {
        +string playerId
        +string displayName
        +number seat
        +role host|player
        +bool ready
        +bool online
        +bool voiceMuted  muted for everyone by the host
    }
    class MatchSummary {
        +string id
        +string gameId
        +status active|finished|abandoned
        +seats  seat and playerId pairs
        +Outcome|null outcome
    }
    class MatchUpdate {
        +string matchId
        +string gameId
        +number seat
        +Object[] events
        +Object view
        +string[] legalActions
        +Move[] legalMoves
        +Outcome|null outcome
        +number commandCount
    }
    class ErrorBody {
        +string code
        +string message
        +gameError  code and message
        +awaySeats  seat and displayName pairs
    }
    RoomView *-- MemberView
    RoomView *-- MatchSummary
```

Two different ids name a player: `playerId` is the guest's UUID, used for rooms and identity, and `seat` is a whole number from 1 that serves as the player's id **inside a match**. `MatchSummary.seats` maps between them, and `outcome.winners` are seats.

## Limits (`LIMITS`)

| Limit | Value |
|---|---|
| Display name | 1–24 characters after trimming, no control characters |
| Room code | 4 to 8 characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789` (dashes and spaces ignored on input); the server's `ROOM_CODE_LENGTH` (default 4) sets the length of new codes |
| Members per room | 8 (each game's `maxPlayers` is checked at start) |
| WebSocket message | 16 KiB |
| HTTP JSON body | 16 KiB |
| Game command | 4 KiB as JSON, nested at most 6 deep |
| Type names | at most 64 characters, identifier-like |
| `requestId` | at most 64 characters |
| Option numbers | whole, absolute value at most 1,000,000 |
| Open rooms per guest host | 3 (the server host has no cap) |
| Resume code (`RESUME_CODE_LIFETIME_MS`) | 5 minutes, one use, one per guest |
| Resume code from the server host (`HOST_RESUME_CODE_LIFETIME_MS`) | 30 minutes, one use, one per guest |
| Away before another device can take the seat (`SEAT_FREE_AFTER_MS`) | 30 seconds |
| Voice SDP (`MAX_VOICE_SDP_LENGTH`) | 12 KiB |

`validateGameCommand` also refuses a command that carries `playerId`: the server sets it from the sender's seat, so a client can't act for another seat.

## Error codes (`ERROR_CODE`)

| Code | Typical status | When |
|---|---|---|
| `bad_request` | 400 | malformed body or field |
| `payload_too_large` | 413 | body over the limit |
| `rate_limited` | 429 | too many requests, messages or sockets |
| `not_found` | 404 | no such API route, or a resume code that is no longer good |
| `unauthenticated` | 401 | no identity cookie (choose a name first) |
| `not_server_host` | 403 | bad host token, or guest rooms are off |
| `forbidden_origin` | 403 | WebSocket from another site's page |
| `not_member` | 403 | not in this room |
| `not_host` | 403 | only the host can do that |
| `room_not_found` | 404 | no such room, wrong code, closed, or not yours to see |
| `room_full` | 409 | 8 members already |
| `too_many_rooms` | 409 | guest already hosts 3 open rooms |
| `too_many_presets` | 409 | the player already has 20 presets for the game |
| `preset_name_taken` | 409 | the player already has a preset of that name for the game |
| `wrong_status` | 409 | action not allowed in the room's status |
| `player_not_found` | 404 | kick target isn't in the room, nobody has the seat to take, or no such guest for a resume code |
| `seat_in_use` | 409 | the player whose seat it is hasn't been away long enough |
| `seat_moved` | 403 / 409 | another device took over the caller's seat: 403 to a subscribe, 409 to a join |
| `unknown_action` | 404 | no such room action |
| `unknown_game` | 409 | server doesn't host that game |
| `voice_off` | 409 | `voiceJoin` while voice chat is off for the room |
| `bad_options` | 409 | the game refused the options |
| `wrong_player_count` | 409 | too few or too many players for the game |
| `not_ready` | 409 | someone isn't ready |
| `no_active_match` | 409 / 404 | no match on |
| `command_refused` | 422 | the game refused the command; see `gameError.code` |
| `internal` | 500 | a bug; nothing revealed |

Game error codes (`gameError.code`) are each game's own list, which spreads in core's `CoreErrors` (`NOT_YOUR_TURN`, `WRONG_PHASE`, `CARD_NOT_THERE` and so on). They are UPPER_CASE, so they can't be confused with protocol codes.
