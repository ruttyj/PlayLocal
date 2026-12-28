# 9. Testing

The architecture is shaped so that almost everything can be tested without a network, a real clock or Electron. Each layer is tested on its own, and a few tests drive whole matches end to end.

```mermaid
flowchart BT
    subgraph Unit["Unit tests (fast, no I/O)"]
        Core["packages/core/tests<br/>mocha"]
        GamesT["games/*/tests<br/>mocha"]
        Proto["packages/protocol/test"]
        UI["packages/ui-kit/test<br/>vitest + jsdom"]
        WebT["apps/web tests<br/>vitest"]
        Desk["apps/desktop/test<br/>node --test, fakes for Electron"]
    end
    subgraph Server["Server tests (node --test)"]
        SrvUnit["services, actions, repositories,<br/>realtime (fake sockets), http (in-process),<br/>database migrations, scheduler"]
        SrvInt["integration: whole matches of every game<br/>played by bots through the server"]
    end
    subgraph E2E["End to end (Playwright)"]
        Flows["flows.spec.js<br/>host link, room, invite, lobby, results"]
        GamesE["games.spec.js<br/>every game played by tapping the real UI<br/>on phone-sized Chromium"]
        UndoE["undo.spec.js<br/>a PlaySkip play and a discard<br/>taken back, and ones that stand"]
    end
    Unit --> Server --> E2E
```

Commands:

```
npm test         # every workspace's unit and server tests
npm run e2e      # Playwright: real server, phone-sized browsers, whole matches
```

## What each layer tests

| Layer | Location | Approach |
|---|---|---|
| Core | `packages/core/tests` | runtime, phases, zones and redaction, requests, cards, RNG; `raceGame.js` is a minimal game used as a fixture |
| Games | `games/<name>/tests` | rules per action, scenarios and views. PlayDeal's tests use `PlayDealGame` (a lobby-driven harness) and a table built with dealing and shuffling turned off, so the cards are exactly as described. Seeded random play through `@play/core/testing` proves every legal move dispatches |
| Protocol | `packages/protocol/test` | every validator, including hostile input |
| Server | `apps/server/tests` | each service, action and repository against `Database.openInMemory()`; realtime with `fakeSockets.js`; HTTP through `httpHarness.js`; migrations; the sweep |
| Server integration | `apps/server/tests/integration` | `climbMatch`, `playDealMatch`, `playSkipMatch`, `playFlipMatch`: bots (`support/*Bot.js`) play full matches through the server; the Climb test also restarts the server mid-match and resumes it (and `MatchService.test.js` uses `forgetLiveMatches` to prove a match rebuilds from the database) |
| ui-kit | `packages/ui-kit/test` | components, motion planning, playback queue, cues |
| Web | `apps/web` | pure logic (`reduceMessage`, lobby logic, ranking, table models, targeting), and screens in jsdom with a stand-in `fetch` and socket (`resume.test.jsx`, `awaySeats.test.jsx`) |
| Desktop | `apps/desktop/test` | hosting session, server and tunnel processes, retry policy, IPC checks, renderer helpers; Electron APIs are injected and faked |
| End to end | `e2e/tests` | `PlayServer` boots a real server, and `Player` drives a phone-sized browser. Moves are chosen from the `legalMoves` the client received and tapped on the table |

## Test seams the architecture provides

```mermaid
flowchart LR
    subgraph Seams
        A["createServer(config, options)<br/>logger, now, games, epoch,<br/>database, newSeed"]
        B["Database.openInMemory()"]
        C["GameRuntime seed<br/>(deterministic matches)"]
        D["MatchService.forgetLiveMatches()<br/>(prove a match rebuilds from the DB)"]
        E["RealtimeServer.receive / disconnect<br/>(drive with fake sockets)"]
        F["createRoomStore({ createClient })<br/>RealtimeClient({ createSocket })"]
        G["Launcher modules take fork, spawn,<br/>fetch, powerSaveBlocker, ... as arguments"]
        H["GameRuntime.getStateForTests()"]
    end
```

- **Determinism** makes game tests exact: the same seed and commands always give the same match, so a failing scenario can be replayed.
- **Lazy parts and providers** let a test build the whole server with a fake clock, a quiet logger, an in-memory database, a fixed seed and only the games it needs (`SHOW_EXAMPLE_GAMES` adds Climb, whose matches are short).
- **Pure reducers and policies** (`reduceMessage`, `retryPolicy`, `hostingStatus`, table models) are tested as plain functions.
