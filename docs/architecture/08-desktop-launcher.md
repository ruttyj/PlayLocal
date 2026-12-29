# 8. Desktop launcher: `apps/desktop`

The launcher is an Electron app that makes hosting one click: **Start hosting** picks a port, runs the game server with a fresh host token, opens a Cloudflare quick tunnel to it, shows the public link and its QR code, keeps the computer awake, and lists the open rooms.

The launcher runs the **unchanged** server (`apps/server/src/index.js`), configured only through environment variables. It doesn't link to server code.

## Processes

```mermaid
flowchart TB
    subgraph Electron["Electron app"]
        Main["Main process<br/>src/main/*.js<br/>(Node, full access)"]
        Preload["Preload<br/>src/preload/preload.cjs<br/>(contextBridge: window.launcher)"]
        Renderer["Renderer (sandboxed)<br/>src/renderer/*.jsx<br/>React launcher page"]
    end
    Server["Game server<br/>utilityProcess.fork(build/server/src/index.js)<br/>HOST=127.0.0.1, PORT, DATA_DIR,<br/>STATIC_DIR, HOST_TOKEN"]
    CF["cloudflared<br/>child_process.spawn<br/>tunnel --url http://127.0.0.1:PORT"]
    Browser["Host's default browser<br/>http://localhost:PORT/?hostToken=..."]

    Renderer <-- "ipcRenderer.invoke / on<br/>(allow-listed channels)" --> Preload
    Preload <-- "IPC" --> Main
    Main -- "fork + env" --> Server
    Main -- "spawn" --> CF
    Main -- "GET /api/health<br/>GET /api/host/rooms<br/>PUT /api/host/public-url" --> Server
    Main -- "shell.openExternal" --> Browser
    CF -- "loopback" --> Server
```

**`main.js` is thin glue.** It builds the real dependencies (Electron APIs, `child_process`, `fetch`, paths) and hands them to tested modules. Anything with logic is a separate module with injected dependencies, so it is unit-tested with fakes and no Electron.

## Main-process modules

```mermaid
classDiagram
    direction LR
    class HostingSession {
        <<EventEmitter>>
        +start()
        +stop()
        +retry()
        +getState() snapshot
        +getHostSeatUrl()
        +createResumeLink(player)
        events: state, log, url-changed, rooms
    }
    class ServerProcess {
        <<EventEmitter>>
        +start() Promise
        +stop() Promise
        +logLines
        states: idle, starting, running, stopping, stopped, error
    }
    class TunnelProcess {
        <<EventEmitter>>
        +start() Promise~url~
        +stop() Promise
        +logLines
        states: idle, starting, ready, stopping, stopped, exited, error
    }
    class RoomWatcher {
        <<EventEmitter>>
        +start()
        +stop()
        event: rooms
    }
    class KeepAwake {
        <<factory createKeepAwake>>
        blocks app suspension while hosting
        reports battery power
    }
    class RetryPolicy {
        <<pure functions>>
        +recordFailure(state, now)
        +recordConnected(state, now)
        +didUrlChange(prev, next)
    }
    class TunnelProbe {
        +waitForPublicUrl(url)
    }
    class PortPicker {
        +pickPort(preferred)
    }
    class SettingsStore {
        +load()
        +save(settings)
    }
    class Ipc {
        +registerIpcHandlers(deps)
        +createSenderCheck()
    }
    class AppUpdater {
        +check()
        +download()
        +install()
    }
    HostingSession --> ServerProcess
    HostingSession --> TunnelProcess
    HostingSession --> RoomWatcher
    HostingSession --> KeepAwake
    HostingSession --> RetryPolicy
    HostingSession --> TunnelProbe
    HostingSession ..> PortPicker
    Ipc --> HostingSession
    Ipc --> SettingsStore
    Ipc --> AppUpdater
```

| Module | Job |
|---|---|
| `hostingSession.js` | Orchestrates one hosting session: server, then tunnel, then probe, then publish the URL. Handles tunnel restarts, the room watcher, keep-awake, and cleanup on quit. |
| `serverProcess.js` | Forks the server with a clean env (inherited `PORT` or `HOST_TOKEN` values are removed so the launcher's choices win), waits for `/api/health`, collects log lines, and stops it with kill then force kill. |
| `tunnelProcess.js` | Spawns `cloudflared`, parses the `trycloudflare.com` URL from its output, and reports ready or exit. |
| `tunnelProbe.js` | Waits until the new URL **answers from the internet**: calls `/api/health` over HTTPS at Cloudflare's edge addresses, without ever looking the new name up (a lookup made too early gets "no such host" cached for everyone). It checks every second for a minute, then every 10 s, and never gives up. It also says when the edge can't be reached from this computer. |
| `retryPolicy.js` | Pure: restart a dead tunnel up to 3 times with a growing delay, then give up. A tunnel that stayed up long enough resets the count. |
| `roomWatcher.js` | Polls `GET /api/host/rooms` with the host token for the Rooms panel. |
| `hostApi.js` | `reportPublicUrl`: `PUT /api/host/public-url`, so invite links use the tunnel URL. |
| `portPicker.js` | Uses 7100 when it is free on every loopback address, otherwise an OS-assigned port. |
| `keepAwake.js` | Blocks app suspension while hosting (the display may still sleep once the launcher window is hidden; the page keeps it on until then, see `useWakeLock`) and reports battery power. |
| `settingsStore.js` | `settings.json` in userData: preferred port, data folder and voice relay (TURN URLs, username, credential), read fresh each time, with per-value fallback to defaults. The relay is passed to the server as `VOICE_TURN_URLS` / `VOICE_TURN_USERNAME` / `VOICE_TURN_CREDENTIAL` on its next start. |
| `ipc.js` | The main side of the IPC bridge. Checks that every request comes from the launcher window and validates every payload. |
| `appUpdater.js` | User-initiated updates through electron-updater (Windows NSIS and Linux AppImage; not macOS, whose build is only ad-hoc signed). |
| `binaries.js` | Resolves the `cloudflared` and staged server paths, both packaged and from source. |
| `pagePermissions.js` | Denies web permissions the page doesn't need. |

## Hosting session state machine

```mermaid
stateDiagram-v2
    [*] --> idle
    idle --> starting_server : start()
    starting_server --> starting_tunnel : server healthy
    starting_tunnel --> waiting_for_link : cloudflared ready
    waiting_for_link --> hosting : URL answers from the internet<br/>(after a restart maybe a new one:<br/>'url-changed', players must rescan)
    waiting_for_link --> tunnel_restarting : cloudflared exited unexpectedly
    hosting --> tunnel_restarting : cloudflared exited unexpectedly
    tunnel_restarting --> waiting_for_link : restarted
    tunnel_restarting --> stopping : retries used up
    starting_server --> stopping : stop() / failure
    starting_tunnel --> stopping : stop() / failure
    waiting_for_link --> stopping : stop() / server crashed
    hosting --> stopping : stop() / server crashed
    stopping --> idle : stop() requested
    stopping --> failed : crash, failed start,<br/>or tunnel gave up
    failed --> starting_server : retry()
    idle --> [*]

    state "starting-server" as starting_server
    state "starting-tunnel" as starting_tunnel
    state "waiting-for-link" as waiting_for_link
    state "tunnel-restarting" as tunnel_restarting
```

- Keep-awake is held only in `waiting-for-link`, `hosting` and `tunnel-restarting`.
- The room watcher runs while the server is up (`starting-tunnel`, `waiting-for-link`, `hosting` and `tunnel-restarting`).
- **Waiting for the link.** Cloudflare can take 20 minutes or more to set up a new address ([cloudflared#1835](https://github.com/cloudflare/cloudflared/issues/1835)). The session keeps the same tunnel and keeps checking, because a new tunnel would start the wait again. Meanwhile the host's seat and the rooms work on this computer, no link is shown, and the server isn't told one. If this computer can't reach the edge to check, the link is shown and the server is told it, but the launcher says it couldn't be checked and doesn't say friends can join.
- `failed` means everything is already torn down. `retry()` starts from scratch with a new host token.

## Starting to host

```mermaid
sequenceDiagram
    autonumber
    participant UI as Launcher page
    participant M as Main (HostingSession)
    participant S as Server process
    participant T as cloudflared
    participant P as TunnelProbe
    participant DNS as Public DNS + Cloudflare

    UI->>M: window.launcher.start()
    M->>M: pickPort(preferred), hostToken = random
    M->>S: fork(index.js, env HOST, PORT, DATA_DIR, STATIC_DIR, HOST_TOKEN)
    loop until healthy or timeout
        M->>S: GET /api/health
    end
    M->>M: start the room watcher
    M-->>UI: state: starting-tunnel
    M->>T: spawn tunnel --url http://127.0.0.1:PORT
    T-->>M: https://abc.trycloudflare.com (parsed from output)
    M->>P: waitForPublicUrl(url)
    M->>M: keep awake
    M-->>UI: state: waiting-for-link (host's seat + rooms shown)
    loop until it answers 3 times in a row
        P->>DNS: resolve api.trycloudflare.com, then GET https://abc.../api/health at that address
        DNS-->>P: 530 until the address is set up, then 200
    end
    M->>S: PUT /api/host/public-url { publicUrl } (Bearer token)
    M-->>UI: state: hosting { url } (QR code + link shown)
    UI->>M: openHostSeat()
    M->>M: shell.openExternal(http://localhost:PORT/?hostToken=...)
```

## IPC bridge

The renderer is treated as **untrusted**. It runs sandboxed with context isolation. The preload exposes only `window.launcher`, with fixed channel names (copied into the preload because a sandboxed preload can't require files; a test checks the copy matches `src/shared/ipcChannels.cjs`).

| Renderer to main (invoke) | Main to renderer (push) |
|---|---|
| `launcher:start`, `launcher:stop`, `launcher:retry` | `launcher:state` |
| `launcher:get-state`, `launcher:get-rooms` | `launcher:url-changed` |
| `launcher:open-host-seat`, `launcher:open-external` (https only) | `launcher:rooms` |
| `launcher:create-resume-link` (only for a player in the room list) | |
| `launcher:get-settings`, `launcher:save-settings` | `launcher:power-status` |
| `launcher:choose-data-dir`, `launcher:reset-data-dir`, `launcher:open-data-dir` | `launcher:update-status` |
| `launcher:get-update-status`, `launcher:download-update`, `launcher:install-update` | |
| `launcher:get-power-status`, `launcher:get-app-info` | |

Conventions: a malformed payload **rejects** (only a bug or a hostile page sends one). A valid request that isn't possible right now resolves `{ ok: false, error }` for the UI to show.

## Renderer

A small React page (`src/renderer/`):

```mermaid
flowchart TB
    LA["LauncherApp"] --> HP["HostingPanel<br/>(status, start / stop / retry)"]
    LA --> SP["StartingPanel<br/>(while it starts)"]
    HP --> Share["SharePanel<br/>(while there is a link)"]
    LA --> Seat["HostSeatPanel<br/>(open my seat)"]
    LA --> RoomsP["RoomsPanel<br/>(open rooms and their players)"]
    RoomsP --> RP["RoomPlayer<br/>(way-back link)"]
    Share --> SL["ShareLink<br/>(QrCode beside the link and Copy)"]
    RP --> SL
    LA --> Set["SettingsPanel<br/>(port, data folder, voice relay, updates)"]
    Hooks["launcherHooks.js<br/>(subscribe to window.launcher pushes)"] --> LA
```

Pure helpers (`hostingStatus.js`, `roomList.js`, `errorMessage.js`) turn session snapshots into what the panels show, and are unit-tested.

**Look.** The page uses ui-kit's stylesheet for its colours and surfaces (`pk-room`, `glass`, `well`, `btn-primary`, `btn-ghost`) and the web client's two fonts, which are bundled because the page can't reach the network. `launcher.css` loads after it and adds the launcher's own layout and sizes. While friends can join, a light runs round the hosting panel. It's the only moving light, and it stands still for someone who asked for less movement.

The QR codes are dark on an ivory card, which is CSS (`.qr`): the code itself has a transparent ground and no margin. The card's padding is the clear border a scanner needs, so don't make it smaller.

**Way-back links.** Each player in the rooms panel has a "Way-back link" button, for when their browser no longer knows them. The main process asks the server for a one-time code and answers with `<share link>/r/<code>?resume=<one-time code>`, which works for 30 minutes ([chapter 4](04-server.md#identity-and-security)). The page shows it as a QR code, as text and to copy, and hides it once the share link has changed, since it points at the old address. While the tunnel is down the link is on `localhost`, and the panel says so.

## Build and packaging

```mermaid
flowchart LR
    W["npm run build -w @play/web<br/>apps/web/dist"] --> ST
    R["vite build<br/>launcher page"] --> PKG
    C["fetch-cloudflared<br/>(pinned version)"] --> PKG
    ST["scripts/stage.mjs<br/>build/server: server src + prod node_modules,<br/>@play/* copied in (no symlinks),<br/>better-sqlite3 rebuilt for Electron<br/>build/web: client dist"] --> PKG["electron-builder<br/>(scripts/dist.mjs)"]
    PKG --> I["installer / AppImage"]
```

- `npm run desktop` builds the client and the launcher page, fetches `cloudflared`, stages, and starts Electron.
- `npm run desktop:dist` builds an installer for the current OS.
- **Why a staged copy, not links:** the server tests need `better-sqlite3` built for the system Node ABI in the root `node_modules`. Only the staged copy is rebuilt for Electron's ABI.
