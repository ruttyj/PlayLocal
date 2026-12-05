# Server API (for the web client)

The Play server (`apps/server`) as the web client sees it. Names, limits and message types come
from `@play/protocol` (`constants.js`, typedefs in `types.js`); import them, don't copy strings.
The client is served by the same server, so every call is same-origin and relative (`/api/...`).

## Errors

Every failure, over HTTP and realtime, is an `ErrorBody`: `{ code, message, gameError? }`.
`code` is one of `ERROR_CODE`; `message` is a sentence fit to show. A refused game command is
`422 command_refused` with the game's own `{ code, message }` in `gameError`. Common statuses:
400 `bad_request`, 401 `unauthenticated` (choose a name first), 403 `not_server_host` /
`not_member` / `not_host`, 404 `not_found` / `room_not_found`, 409 `wrong_status` etc.,
413 `payload_too_large`, 429 `rate_limited`, 500 `internal`.

## Identity

Guests have no accounts: a guest picks a display name and the server sets an httpOnly cookie
(`play_id`) that identifies them from then on (refreshes, reconnects). The client never reads
cookies; it asks `GET /api/identity`. Cookies are `SameSite=Lax`, `Secure` over https.

The **server host** is whoever runs the launcher. Their seat link is
`http://localhost:<port>/?hostToken=<token>` (`HOST_TOKEN_PARAM`). A second httpOnly cookie
(`play_host`) marks them as host; it is bound to their player and to this boot's token.

### Landing on `?hostToken=` (SPA flow)

1. On boot, read `hostToken` from `location.search`, then remove it at once with
   `history.replaceState` (keep it in memory only, never in storage).
2. `POST /api/identity/host { hostToken }`:
   - `200` IdentityView with `isServerHost: true`: done (the guest already had a name).
   - `403 not_server_host`: the token is stale or wrong (server restarted). Drop it and carry on
     as a normal guest.
   - `401 unauthenticated`: the token is good but there is no guest yet. Show the name screen and
     send the token with the name: `POST /api/identity { displayName, hostToken }`.
3. Without a token: `GET /api/identity`; on 401 show the name screen and
   `POST /api/identity { displayName }`.

## HTTP routes

| Route | Needs | Body / answer |
|---|---|---|
| `GET /api/health` | - | `{ ok: true, games }` |
| `GET /api/config` | - | `ServerConfigView` `{ publicUrl, allowGuestRooms }` |
| `GET /api/games` | - | `{ games: GameSummary[] }` (first = default game) |
| `GET /api/identity` | guest | `IdentityView` `{ playerId, displayName, isServerHost }` |
| `POST /api/identity` | - | `{ displayName, hostToken? }` -> IdentityView; renames an existing guest |
| `POST /api/identity/host` | (guest) | `{ hostToken }` -> IdentityView; see the landing flow |
| `GET /api/rooms` | guest | `{ rooms: RoomView[] }` your open rooms (all open rooms for the host) |
| `POST /api/rooms` | guest | `{ gameId?, options? }` -> `{ room }` (any guest while `allowGuestRooms`, the default, up to `LIMITS.MAX_ROOMS_HOSTED_PER_GUEST` open rooms each; otherwise the server host only) |
| `POST /api/rooms/join` | guest | `{ code }` (any case) -> `{ room }` |
| `GET /api/rooms/:roomId` | member / host | `{ room: RoomView }` |
| `GET /api/rooms/:roomId/match` | seated player | `{ match: MatchUpdate }` |
| `POST /api/rooms/:roomId/actions/:name` | member | action body -> `{ room, ... }` |

Display names are 1-24 characters after trimming; room codes are 4 to 8 characters from
`ROOM_CODE_ALPHABET` (new rooms get `ROOM_CODE_LENGTH`, default 4). Identity creation is rate-limited (30/min per address). JSON bodies are
capped at 16 KiB.

### Room actions (`ROOM_ACTION`)

Run over HTTP above or the realtime `action` message; both answer `{ room: RoomView, ...extra }`.

| Name | Body | Who |
|---|---|---|
| `leave` | `{}` | member |
| `kick` | `{ playerId }` | room host |
| `setGame` | `{ gameId }` | room host, lobby |
| `setOptions` | `{ options }` | room host, lobby |
| `ready` | `{ ready: boolean }` | member, lobby |
| `start` | `{}` | room host; everyone ready, player count fits the game |
| `rematch` / `returnToLobby` | `{}` | room host, after a match |
| `command` | `{ command }` | seated player; prefer the realtime `command` message |

## Invite links and the public URL

The host opens their seat on `localhost`, so `location.origin` is wrong for invites. Build every
invite / QR link from `GET /api/config`'s `publicUrl` (the launcher's tunnel, e.g.
`https://x.trycloudflare.com`), falling back to `location.origin` when it is `null`. It changes
when the tunnel restarts: re-read it when showing an invite (it is cheap) rather than caching it
for the session. Invite link format is the client's choice (e.g. `<publicUrl>/join/<code>`).

## Realtime (`/api/realtime`)

Connect `ws(s)://<location.host>/api/realtime` after the guest has a name (the upgrade sends the
cookies; without them it is refused with 401). A browser page must be on this server's own host
or the public URL, else the upgrade is refused with 403 `forbidden_origin`. Messages are JSON,
at most 16 KiB; a socket may send 40 messages per 10 s (server-configurable), then gets
`error rate_limited`.

Client -> server (`CLIENT_MESSAGE`):

- `ping` -> `pong`. Send one every ~20 s; the server drops sockets that stop answering its pings.
- `subscribe { roomId, epoch?, lastSeq? }`: start hearing a room. Send `epoch` + `lastSeq` (both
  or neither) from the last message you saw to resume after a reconnect.
- `unsubscribe { roomId }`
- `action { requestId, roomId, name, body? }`: a room action.
- `command { requestId, roomId, command }`: a game command `{ type, ...fields }`; the server sets
  `playerId` to your seat.

Server -> client (`SERVER_MESSAGE`):

- `welcome { epoch, playerId }` once on open.
- `subscribed { roomId, epoch, seq }`, then a `room` (and a `match` when one is on).
- `resync { roomId }`: your position was stale (new epoch or missed seqs); drop the room's local
  state and use the `room` / `match` snapshot that follows.
- `room { roomId, epoch, seq, room: RoomView }`: the room as it is now.
- `match { roomId, epoch, seq, match: MatchUpdate }`: your seat's view after each command, with
  that command's `events` redacted for you (empty in a snapshot).
- `removed { roomId }`: you left, were kicked, or the room closed. Stop showing it.
- `result { requestId, ok, body? , error? }`: the answer to an `action` / `command`
  (`error` is an ErrorBody).
- `error { code, message, requestId? }`: a message the server could not take.

`seq` goes up by one per room per broadcast; a new `epoch` means the server restarted.

## Shapes (typedefs in `packages/protocol/src/types.js`)

- `RoomView { id, code, status, gameId, options, hostPlayerId, version, members, match }`;
  `MemberView { playerId, displayName, seat, role, ready, online }`;
  `MatchSummary { id, gameId, status, seats, outcome }`.
- `MatchUpdate { matchId, gameId, seat, events, view, legalActions, legalMoves, outcome,
  commandCount }`. `view` is the game's own per-seat view; `legalActions` lists command types
  you may send now. `legalMoves` lists every complete move this seat may send now:
  `{ command, label?, source?, targets: [], requestId?, picks? }`, where `source`/`targets` name
  places by `zoneId`, `cardId`, `playerId` or `area`, and `picks` (`{ field, kind: 'cards',
  options, min, max, minValue? }`) describes cards the player still chooses; `command` already
  holds a suggested choice and never carries `playerId` (the server sets it), so it can be sent
  as is. See core-contract.md for details.
- `GameSummary { id, name, version, minPlayers, maxPlayers, defaultOptions }`.

## Launcher-only (not for the web client)

`/api/host/*` takes `Authorization: Bearer <hostToken>` and no cookies: `GET /api/host/rooms`
(`{ rooms: HostRoomSummary[] }`) and `PUT /api/host/public-url { publicUrl | null }`.
