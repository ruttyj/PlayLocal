# Architecture

These pages describe how Play is built: what each package does, how they depend on each other, and how a move travels from a phone to the game rules and back. They describe the code as it is. For the reasons behind the design and the decisions still open, see [docs/plans](../plans/README.md).

The diagrams are [Mermaid](https://mermaid.js.org/). GitHub, VS Code (with a Mermaid extension) and most Markdown viewers draw them.

## Reading order

| # | Page | What it covers |
|---|---|---|
| 1 | [Overview](01-overview.md) | The system as a whole: who runs what, the monorepo, package dependencies, the main principles |
| 2 | [Game engine (`@play/core`)](02-core-engine.md) | `GameDefinition`, `GameRuntime`, the dispatch pipeline, phases, zones and visibility, requests, replay |
| 3 | [Game packages](03-game-packages.md) | How a game is built on core, PlayDeal in depth, PlaySkip, PlayFlip, Climb, and adding a new game |
| 4 | [Server (`apps/server`)](04-server.md) | The provider container, layers, room actions and the unit of work, matches, realtime channels, identity and security |
| 5 | [Data model and persistence](05-data-model.md) | The SQLite schema, event-sourced matches, snapshots, migrations and backups |
| 6 | [Protocol (`@play/protocol`)](06-protocol.md) | The HTTP API, the WebSocket messages, sequence numbers and resync, error codes |
| 7 | [Web client (`apps/web`)](07-web-client.md) | Routes, client state, the realtime client, game table plugins, `@play/ui-kit` |
| 8 | [Desktop launcher (`apps/desktop`)](08-desktop-launcher.md) | Electron processes, the hosting session, the Cloudflare tunnel, IPC |
| 9 | [Testing](09-testing.md) | What is tested where, and the test seams the architecture provides |

## The short version

```mermaid
flowchart LR
    subgraph Phones["Players' phones (browser)"]
        Web["apps/web<br/>React client"]
    end
    subgraph Host["Host's computer"]
        Launcher["apps/desktop<br/>Electron launcher"]
        Server["apps/server<br/>Express + ws + SQLite"]
        Tunnel["cloudflared<br/>quick tunnel"]
        Games["games/*<br/>rules on @play/core"]
    end
    Web -- "HTTPS + WebSocket" --> Tunnel
    Tunnel -- "loopback" --> Server
    Launcher -- "starts / stops" --> Server
    Launcher -- "starts / stops" --> Tunnel
    Server -- "dispatch(command)" --> Games
```

- **The game rules run only on the server.** The client draws the per-seat view the server sends and posts moves back. It imports no game package, apart from one small file that PlaySkip shares ([chapter 7](07-web-client.md)).
- **Every game is a `GameDefinition`** built with `@play/core`. That definition is the only thing the server knows about a game.
- **Matches are event-sourced.** A match is saved as its seed, options and accepted commands, and is rebuilt by replay.
- **Room changes go through one path** (`RoomActionRunner`): one SQLite transaction, then a publish to every subscribed socket.
