# 1. Overview

## What Play is

Play is a small platform for card games with friends. One person (the **host**) runs the desktop launcher. The launcher starts a game server on their computer and shares it through a Cloudflare quick tunnel. Friends open the invite link or scan the QR code on their phones. Nothing is installed on the phones.

A **room** has a lobby where the players pick a game and its options. The room plays a **match** of that game, shows the results, and can then rematch or go back to the lobby to pick another game.

Three games are built in (PlayDeal, PlaySkip, PlayFlip), plus a tiny example game (Climb) that shows how a game is built.

## System context

```mermaid
flowchart TB
    HostUser(["Host<br/>(runs the launcher)"])
    Friend(["Friends<br/>(phones)"])

    subgraph HostPC["Host's computer"]
        direction TB
        Launcher["Desktop launcher<br/>(Electron main + renderer)"]
        ServerProc["Game server<br/>(Node utility process)"]
        DB[("play.db<br/>SQLite")]
        CF["cloudflared<br/>(child process)"]
        HostBrowser["Host's own browser<br/>(host seat)"]
    end

    CFEdge["Cloudflare edge<br/>https://*.trycloudflare.com"]

    HostUser --> Launcher
    HostUser --> HostBrowser
    Launcher -- "fork, env config" --> ServerProc
    Launcher -- "spawn" --> CF
    Launcher -- "GET /api/host/rooms<br/>PUT /api/host/public-url<br/>POST /api/host/resume-code<br/>(Bearer host token)" --> ServerProc
    ServerProc --> DB
    CF -- "http://127.0.0.1:port" --> ServerProc
    CFEdge <--> CF
    Friend -- "HTTPS / WSS" --> CFEdge
    HostBrowser -- "http://localhost:port<br/>?hostToken=..." --> ServerProc
```

Things to note:

- The server listens on **loopback only** (`127.0.0.1`) by default. Other devices reach it only through the tunnel, which dials loopback.
- The **host token** is a random secret made per boot by the launcher. The launcher uses it as a Bearer token for its own `/api/host` routes, and the host's browser exchanges it for a host cookie, which lets them moderate any room.
- The same server can run without the launcher (`npm start -w @play/server`) for development.

## The monorepo

An npm workspaces monorepo. Node 20+, ESM throughout.

```
packages/
  core/        @play/core       the game kernel: commands, guards, zones, phases, views, replay (no I/O)
  protocol/    @play/protocol   messages, limits, validation and error codes shared by server and client
  ui-kit/      @play/ui-kit     design tokens, card/pile/hand components, motion, sound and haptics
games/
  playdeal/    @play/game-playdeal
  playskip/    @play/game-playskip
  playflip/    @play/game-playflip
  _example/    @play/game-example   Climb: the smallest complete game
apps/
  server/      @play/server     Express 5 + ws + better-sqlite3: rooms, matches, identity, realtime
  web/         @play/web        Vite + React mobile-first client
  desktop/     @play/desktop    Electron launcher: runs the server and a Cloudflare quick tunnel
e2e/           Playwright: whole matches played through the real UI on phone-sized browsers
```

### How packages find each other

The root `package.json` declares `packages/*`, `games/*`, `apps/*` and `e2e` as workspaces. `npm install` links every workspace into `node_modules/@play/<name>` as a symlink to its folder. So `import { playDeal } from '@play/game-playdeal'` in the server resolves to `games/playdeal/src/index.js` (the package's `exports` entry). There is no build step for the libraries: an edit under `games/*/src` takes effect on the next server start.

### Package dependency graph

```mermaid
flowchart BT
    core["@play/core"]
    protocol["@play/protocol"]
    uikit["@play/ui-kit"]

    playdeal["@play/game-playdeal"]
    playskip["@play/game-playskip"]
    playflip["@play/game-playflip"]
    example["@play/game-example"]

    server["@play/server"]
    web["@play/web"]
    desktop["@play/desktop"]
    e2e["e2e"]

    playdeal --> core
    playskip --> core
    playflip --> core
    example --> core

    server --> core
    server --> protocol
    server --> playdeal
    server --> playskip
    server --> playflip
    server --> example

    web --> protocol
    web --> uikit
    web -. "special-cards only" .-> playskip

    desktop -. "runs as a child process<br/>(staged copy)" .-> server
    desktop -. "serves its built dist" .-> web
    e2e -. "drives over HTTP / browser" .-> server
```

The client depends on `@play/protocol` and `@play/ui-kit`. It never imports `@play/core` or a game's rules, so they cannot leak into the browser bundle and the client cannot decide anything the server has not. The one file it takes from a game is `@play/game-playskip/special-cards`, which has no imports of its own ([chapter 7](07-web-client.md)).

## Layers at a glance

```mermaid
flowchart TB
    subgraph Client["apps/web (browser)"]
        Routes["Routes: Home, Room"]
        Shell["Lobby / MatchScreen / Results"]
        Plugins["Game table plugins<br/>(draw the view, pick moves)"]
        Store["roomStore (Zustand)<br/>+ React Query"]
        RTC["RealtimeClient (WebSocket)"]
    end

    subgraph Server["apps/server (Node)"]
        HTTP["HTTP controllers"]
        WS["RealtimeServer + handlers"]
        Runner["RoomActionRunner<br/>(transaction + publish)"]
        Services["RoomService / MatchService<br/>IdentityService / PresenceService"]
        Channels["RoomChannels<br/>(per-room numbered stream)"]
        Repos["Repositories"]
        Registry["GameRegistry"]
    end

    subgraph Engine["Game rules"]
        Runtime["GameRuntime (@play/core)"]
        Defs["GameDefinitions (games/*)"]
    end

    DB[("SQLite")]

    Routes --> Shell --> Plugins
    Plugins --> Store
    Store <--> RTC
    RTC <--> WS
    Shell --> HTTP
    HTTP --> Runner
    WS --> Runner
    WS --> Channels
    Runner --> Services
    Runner --> Channels
    Services --> Repos --> DB
    Services --> Registry
    Services --> Runtime
    Runtime --> Defs
    Channels --> Services
```

## Core principles

These run through every layer, and most later pages come back to them.

1. **The server is the only authority.** Clients send intents (a room action, or a game command). The server validates them at the boundary with `@play/protocol`, checks access, runs the game's guards, and either refuses or applies. Even client-side hints such as legal moves come from the server.
2. **Games are data plus pure functions on a state.** A game declares its zones, phases and actions. `@play/core` runs them through one `dispatch` entry point. Games do no I/O and get all randomness from a seeded RNG, which makes them deterministic.
3. **Event sourcing.** A match is stored as how it was set up plus every accepted command. Loading replays them. This gives restart survival and a full history, and keeps the database schema independent of any game.
4. **Each player sees only what they may see.** Visibility is declared once per zone kind. Views and event redaction both come from that declaration, so hidden cards stay hidden in views *and* in the event stream.
5. **One path for every room change.** HTTP routes, realtime messages and server-side jobs (the stale-room sweep, abandoning a match that won't replay) all go through `RoomActionRunner`: load, check access, check status, handle, bump the version, commit, then publish.
6. **Publish snapshots, not diffs.** Every change sends the full room view, and a per-seat match view. A client that missed messages is told to resync and gets a fresh snapshot. There's no replay of missed messages.
7. **Fail at load time.** `defineGame`, `defineActions`, `definePhases` and `defineZones` check their input and throw when the game module loads, not mid-match. The server config throws at boot on a bad value.

## Technology

| Area | Choice |
|---|---|
| Language | JavaScript (ESM), JSDoc types |
| Server | Node 20+, Express 5, `ws`, `better-sqlite3` |
| Client | React, Vite, React Router, TanStack Query, Zustand, Tailwind (via the ui-kit preset), Framer Motion, `sonner` toasts |
| Desktop | Electron (main + sandboxed renderer + preload), `utilityProcess` for the server, `cloudflared` for the tunnel |
| Tests | Node test runner / Vitest for units, Playwright for end-to-end |

## A request end to end

Here is what happens when a player plays a card. Each step is described in more detail on the later pages.

```mermaid
sequenceDiagram
    autonumber
    participant UI as Table plugin (web)
    participant RC as RealtimeClient
    participant RS as RealtimeServer
    participant AR as RoomActionRunner
    participant DB as SQLite
    participant MS as MatchService
    participant GR as GameRuntime
    participant CH as RoomChannels
    participant P as Every seated socket

    UI->>RC: sendCommand({ type: 'bankCard', cardId: 12 })
    RC->>RS: { type: 'command', requestId, roomId, command }
    RS->>RS: rate limit, parse, validateClientMessage
    RS->>AR: runAction('command', { caller, roomId, body })
    AR->>DB: BEGIN
    AR->>AR: load room, AccessPolicy 'member', status 'playing'
    AR->>MS: dispatch(work, member, command)
    MS->>GR: dispatch({ ...command, playerId: seat })
    GR-->>MS: { ok: true, events }
    MS->>DB: INSERT match_commands (seq)
    MS-->>AR: { seq }
    AR->>DB: bump rooms.version, COMMIT
    AR->>CH: publishRoom, publishMatch(events)
    CH->>P: 'room' + per-seat 'match' (view, redacted events, legal moves)
    RS-->>RC: { type: 'result', requestId, ok: true }
```
