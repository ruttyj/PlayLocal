# Play Platform — multi-room card-game host

Goal: one host runs a local server. An Electron launcher shares it through a Cloudflare quick tunnel, and friends join from a link on their phones. Each **room** has a lobby where the players pick a game (PlayDeal, PlayCount or PlayFlip) and can switch to another between matches. Every game is built on one shared card-game core.

Run state for the orchestrator lives in `%TEMP%\orchestrate\multi-game-platform\`: `scout-findings.md`, `progress.md`, worker reports and handoffs. This file is the plan of record. Record decisions in `decisions.md` next to it.

---

## 0. Ground rules

- **Original identity, borrowed mechanics only.** PlayDeal, PlayCount and PlayFlip copy the *rules* of Monopoly Deal, Skip-Bo and Flip 7. They do not copy names, card art, card text, logos, trade dress or look. Use our own card titles: for example, replace real property and street names with invented set names, and write our own action-card names. Commit `554253c` matched the deck's *composition* to the official game, which is fine. Audit it for branded names during Phase 1.
- Follow the user's `coding-standards` skill: braced blocks, small flat functions, readable over compact.
- Refactors must keep behaviour. The existing 308 PlayDeal tests stay green at every step.
- Each worker owns its files. Parallel writers run in their own git worktrees and merge back into `engine-architecture`, or into a new `platform` branch cut from it.

## 1. Target architecture

npm workspaces monorepo, Node 20+, ESM throughout:

```
packages/
  core/        @play/core      game kernel: no I/O, deterministic, pure JS
  protocol/    @play/protocol  message types, command/view schemas, error codes (shared server<->client)
  ui-kit/      @play/ui-kit    design tokens, card/pile/hand/zone components, motion presets
games/
  playdeal/    @play/game-playdeal   GameDefinition + rules + tests (today's server/PlayDeal)
  playcount/   @play/game-playcount  Skip-Bo mechanics
  playflip/    @play/game-playflip   Flip 7 mechanics
  */client/                          the game's table UI (React), loaded by the web client
apps/
  server/      Express 5 + ws + better-sqlite3, FlipShowdown-style layering
  web/         Vite + React mobile-first client (shell, lobby, game tables)
  desktop/     Electron launcher (server child process + cloudflared)
```

### 1a. `@play/core`: the reusable foundation

These pieces are lifted out of today's engine and generalised:

| Piece | Source today | Generalisation |
| --- | --- | --- |
| `GameRuntime.dispatch(cmd)` | `PlayDealGame.dispatch` | guard → apply → events → append to command log. Same for every game. |
| Action registry | module-global `actionsByType` | `defineActions([...])` supplied by each game. No globals. |
| Guards / `Result` / errors | `rules/guards.js`, `rules/result.js`, `protocol/errors.js` | unchanged, exported |
| `ZoneStore` | `state/ZoneStore.js` | zone *layouts* declared by the game (per-player zones and shared zones, with visibility: public, owner or hidden) |
| `CardStore` | same | card definitions come from the game's deck manifest. `activeSet` moves to PlayDeal card state. |
| `PlayerStore`, seats, turn order | same | turn order and direction become core helpers |
| Phase machine | `rules/phases.js` (hard-coded) | declarative `phases` map: `{ name, allowedActions, onEnter, next(state) }` |
| Event log + replay | `EventLog`, save/load | save is `{ gameId, version, options, seed, commands[] }`. Load replays the commands. |
| Views / redaction | `views/` | generic `viewFor(playerId)` built from zone visibility, plus game-specific extras |
| RNG | `utils/RandomNumberGen.js` | seeded and serialisable, modernised |
| Pending-response chain | `Request.js` (Just Say No) | a generic "interrupt / response window" primitive that PlayDeal uses (and PlayFlip's Freeze / Flip Three can use) |

**The `GameDefinition` contract** is the only thing the server knows about a game:

```js
{
  id, name, version, minPlayers, maxPlayers,
  optionsSchema, defaultOptions,
  setup({ players, options, rng }) -> initialState,
  actions,             // registry
  phases,              // phase machine
  view(state, playerId),
  legalActions(state, playerId),  // drives UI hints and bots later
  outcome(state) -> null | { winners, scores, finished }
}
```

### 1b. The three games: mechanics to implement

- **PlayDeal:** existing rules ported onto core.
- **PlayCount** (Skip-Bo mechanics), 2–6 players:
  - Deck: numbered cards 1–12 plus wilds.
  - Each player has a stock pile (20 or 30 cards, depending on player count) and four discard piles. There are four shared build piles, which run 1→12 and are cleared when they reach 12.
  - Draw up to 5 cards each turn. The turn ends when you discard. Whoever empties their stock pile first wins.
  - Options: stock size, teams.
- **PlayFlip** (Flip 7 mechanics), 3+ players, push-your-luck:
  - Number cards 0–12, where each value appears as many times as its number.
  - Modifier cards: +2 … +10 and ×2. Action cards: Freeze, Flip Three, Second Chance.
  - On a turn, a player chooses Hit or Stay. Drawing a duplicate number busts the player.
  - Seven unique numbers ends the round and scores a +15 bonus. The first player to reach 200 wins.
  - The round, dealer and scoring loop sits above the hand.

### 1c. Server (`apps/server`), mirroring FlipShowdown

- **Container:** `providers/App.js`, with `register(name, factory)`, lazy `get` and cycle detection. `BaseProvider` handles `register`, `boot` and `shutdown`. Provider order: Config → Database → Identity → GameRegistry → Rooms → Matches → Http → Realtime → Scheduler.
- **Registry:** `GameRegistry` registers the three `GameDefinition`s. Adding a game is one line.
- **Actions:** `RoomActionRunner` runs one transaction: load room, check `AccessPolicy`, run the handler, commit, then publish. Room actions: `create`, `join`, `leave`, `kick`, `setGame`, `setOptions`, `ready`, `start`, `rematch`, `returnToLobby`. Game commands go through `MatchService.dispatch`, which validates, applies to the in-memory runtime, appends to `match_commands` and broadcasts a redacted view per seat.
- **Services:** `IdentityService`, `RoomService`, `MatchService`, `PresenceService`.
- **Repositories:** one per table on a `TableRepository` base.
- **HTTP:** controllers with `router()`. `GET /api/health`, `/api/games`, `/api/rooms`, `POST /api/rooms`, `POST /api/rooms/:id/actions/:name`, `POST /api/identity`.
- **Realtime:** `ws` with `noServer` on `/api/realtime`. Clients subscribe to a room. Every event carries an epoch and a sequence number, and a client that falls behind gets `resync`. `SocketHandlerRegistry` routes messages to handler classes. All message types live in `@play/protocol`.
- **Persistence:** better-sqlite3 in WAL mode. Numbered migrations `{version, name, up}`, a `schema_migrations` table, and a backup before each migration. Database file is `<DATA_DIR>/play.db`. Tables:
  - `players(id, display_name, token_hash, created_at, last_seen)`
  - `rooms(id, code, host_player_id, game_id, options_json, status, created_at, updated_at)`
  - `room_members(room_id, player_id, seat, role, joined_at)`
  - `matches(id, room_id, game_id, game_version, seed, options_json, status, started_at, ended_at, outcome_json)`
  - `match_commands(match_id, seq, player_id, command_json, created_at)`
  - `match_snapshots(match_id, seq, state_json)`: written every N commands to speed up replay
  - `stats(player_id, game_id, played, won)`
- **Restart safety:** on boot, active matches are rebuilt from snapshot plus command replay.
- **Identity (default):** a guest display name plus a random token held in an httpOnly signed cookie, so friends can reconnect after a refresh or a dropped connection. The host gets admin rights through a launcher-issued host token. `AUTH_MODE=cloudflare` (Access JWT) remains an optional mode, as in FlipShowdown.
- **Hardening:** per-socket rate limit, a payload size cap, strict command schema validation, room codes that can't be guessed, and a stale-room sweep in the Scheduler.

### 1d. Web client (`apps/web`)

- **Stack:** Vite, React 18, Tailwind with design tokens, Radix primitives, framer-motion, TanStack Query for REST, a thin WebSocket store (Zustand) for live state, react-router, sonner. The WebSocket URL is relative (`location.host`), so it works through the tunnel as is.
- **Shell:**
  - Join by link → choose a name → room lobby.
  - The lobby shows seats and avatars, ready states, a game picker with cards and a rules summary for each game, options, and an invite link with QR code. There is no chat in v1.
  - Match → results → rematch, or back to the lobby to switch games.
- **Game UIs are plugins:** each `games/*/client` exports `{ id, Table, RulesSheet, Thumbnail }`. The shell lazy-loads them by `gameId`.
- **"AAA" mobile-first bar:**
  - Portrait-first layout with safe-area insets and thumb-zone actions. Landscape and desktop layouts too.
  - Tap-to-select and tap-to-target as the primary input, with drag as an enhancement.
  - Card flight animations between zones, driven by core events through a shared `useZoneTransitions` hook in `@play/ui-kit`.
  - Turn timer ring, haptics (`navigator.vibrate`), sound with a mute control, `prefers-reduced-motion`, 60fps on mid-range phones.
  - Skeleton and loading states, a reconnect banner, PWA install (manifest and icons), dark theme first.
  - Original card art system: SVG templates and colour sets for each game.
- **Design step first:** use the user's `visual-planning` skill to produce proposals pages (lobby, each table, card templates) and settle `decisions.md` before building UI.

### 1e. Desktop launcher (`apps/desktop`), a port of FlipShowdown `desktop/`

- `main.js`: sandboxed, `contextIsolation` on. `hostingSession.js` orchestrates the session. `portPicker.js` picks the port. `serverProcess.js` runs the server with `utilityProcess.fork(apps/server/src/index.js)`, passing PORT, STATIC_DIR and DATA_DIR, and treats it as ready when `/api/health` answers. `tunnelProcess.js` and `tunnelUrl.js` run a quick tunnel and read the trycloudflare URL from its output.
- cloudflared is bundled through `scripts/fetch-cloudflared.mjs`, pinned to a version and checked against a SHA-256.
- Renderer panels: Start/Stop hosting, share link with QR code and copy button, open rooms with player counts, open-in-browser for the host's own seat, settings (data folder, port), and an update banner.
- Packaging: electron-builder (NSIS x64 on Windows, dmg on Mac). `extraResources` holds the staged server, the packages and the built web client. `stage.mjs` rebuilds better-sqlite3 for Electron. Auto-update uses electron-updater.

---

## 2. Phases and orchestration

`→` means a dependency. `∥` means the pieces run as parallel workers in separate worktrees. Write a handoff document at the end of every phase. The orchestrator only reads the short reports and checks the diffs.

### Phase 0: Monorepo and ESM (1 worker, medium)
Set up root workspaces. Move `server/PlayDeal` to `games/playdeal` and convert CommonJS to ESM. Switch mocha to `node --test`, or keep mocha, as long as there is a single root `npm test`. Delete `debug.log`.
**Done when:** all 308 tests pass from the root.

### Phase 1: Extract `@play/core` (1 worker, high effort; split into 1a and 1b if context grows)
- **1a:** move the generic modules into `packages/core` unchanged, with PlayDeal importing them.
- **1b:** generalise them. Add the `GameDefinition` contract, the injected action registry, the declarative phase machine, zone layouts, the response-window primitive and generic views. Rewire PlayDeal as `definePlayDeal()`. Audit card names for branding.
- Add core unit tests, plus a tiny `games/_example` (for example, War) that proves a second game fits.

**Done when:** PlayDeal's tests are green, core is ≥90% covered, and no core module mentions PlayDeal.

### Phase 2: four tracks in parallel (each a worktree)
- **2A PlayCount** (medium–high): rules, options, views, legalActions. Tests for every rule, including scenario tests from fixed seeds.
- **2B PlayFlip** (medium–high): the same, including round and match scoring, and Freeze / Flip Three / Second Chance through the response primitive.
- **2C Server foundation** (high): container, providers, config, Database plus migrations, repositories, Identity, GameRegistry, RoomService, MatchService (replay and snapshots), HTTP, Realtime, and `@play/protocol`. Built against `GameDefinition` with PlayDeal and `_example` only. Integration tests use fake sockets and an HTTP harness, as in FlipShowdown.
- **2D UI design** (high, mostly with the user): visual-planning proposals for the shell, lobby, the three tables and the card templates. Outputs `docs/plans/platform/ui/decisions.md`.

→ Merge order: 2C first, then 2A and 2B register in `GameRegistry`, with a smoke test that each can be started and played through the server by a scripted bot that uses `legalActions`.

### Phase 3: client, in parallel worktrees (needs 2C protocol and 2D decisions)
- **3A** `@play/ui-kit`: tokens, Card/Pile/Hand/Zone/Seat, motion presets, `useZoneTransitions`.
- **3B** web shell: routing, identity, lobby, game picker, invite/QR, reconnect, results/rematch, PWA.
- **3C, 3D, 3E:** PlayDeal, PlayCount and PlayFlip tables. Start these after the 3A API is stubbed: one worker for 3A's interfaces first, then the three tables in parallel.

### Phase 4: desktop launcher (∥ with Phase 3; needs 2C)
Port FlipShowdown `desktop/`, adapted to the workspace paths. Build the installer.

### Phase 5: hardening and review
- Playwright multi-browser end-to-end tests: 3–4 mobile-viewport clients join through a room code, play each game to completion, switch games, disconnect and reconnect, and the server restarts mid-match.
- Lighthouse mobile checks.
- `/code-review` plus the factory security reviewer (the tunnel exposes the server to the internet) and the UX reviewer.
- Fix-up workers handle the findings, and a final full test and build runs through a worker.

### Out of scope for v1 (noted for later)
AI bots (the `legalActions` hook makes them easy later), spectators, chat and emotes, extra host controls (pause, undo, house rules), named tunnels or custom domains, accounts across hosts.

---

## 3. Decisions taken by default (change any of them in `decisions.md`)

1. **Plain JS with ESM and JSDoc types, not TypeScript.** This matches both existing codebases. `@play/protocol` gets JSDoc typedefs plus runtime validators.
2. **Guest identity with a reconnect cookie**, not email. Friends joining through a link shouldn't need an account.
3. **One active match per room.** A room can switch games between matches, and match history is kept.
4. **Matches are event-sourced** (seed plus command log), with periodic snapshots. This reuses the engine's existing replay design.
5. **Quick tunnel** (a trycloudflare URL that changes every session), as in FlipShowdown.
6. **Build on the `engine-architecture` branch line** in a new `platform` branch. Each parallel track gets its own worktree branch and is merged back by the orchestrator.

## 4. User decisions (2026-11-28)

7. **PlayDeal keeps the official deck counts and values exactly.** Only card and set names (and art) are renamed.
8. **No chat or emotes in v1.**
9. **Host controls are kick, choose game, set options and start only.** No pause, undo or house-rules tools.
