# 7. Web client: `apps/web`

A mobile-first React app built with Vite. The server serves the built client from `apps/web/dist`, so players reach it at the same origin as the API, through the tunnel or on localhost. In development, `npm run dev -w @play/web` runs Vite on port 5173 and proxies `/api` to the server.

**The client holds no game rules.** It depends on `@play/protocol` and `@play/ui-kit`. Everything about a match (the view, the legal moves, the card definitions) comes from the server in each `MatchUpdate`.

One file is shared with a game: `@play/game-playskip/special-cards`, what each of PlaySkip's special cards does to a number and which cards fit a build pile. The deck editor offers its operations before there is a match, and the table shows what a play would make of each pile and what can follow it before the server has answered. Functions can't be sent in a view, and a copy here would have to be kept in step. The file imports nothing, so no other rules come with it, and the server still decides every move.

## Source layout

```
apps/web/src/
  main.jsx              entry: fonts, styles, taking secrets off the URL, QueryClient, Router
  App.jsx               shell: routes, toaster, reconnect banner, host-token exchange
  routes/               HomeRoute (/), RoomRoute (/r/:code)
  api/                  http.js (fetch wrapper, ApiError), queries.js (React Query hooks)
  identity/             hostToken.js (trades ?hostToken= for the host cookie), resumeCode.js (trades ?resume=
                        for the identity of a guest on another device), takeFromUrl.js
  realtime/             RealtimeClient (socket), roomStore (Zustand), useRoomActions
  lobby/                Lobby, GameSheet, OptionsForm, InviteSheet, lobbyLogic
  match/                MatchScreen, ResumeSheet, Results, ranking, useFinalMoment, matchPlayers
  games/                registry.js, useGamePlugin.jsx, one folder per game table
  voice/                voice chat: voiceStore, VoiceMesh (WebRTC), SpeakingMeter, useVoice, VoiceButton, VoiceSheet, VoiceAudio
  components/           NameSheet, AwaySeats, ReconnectBanner, TopBar, Skeletons, ErrorBoundary, ...
```

## Component structure

```mermaid
flowchart TB
    main["main.jsx<br/>QueryClientProvider + BrowserRouter"] --> App
    App --> RB["ReconnectBanner"]
    App --> EB["ErrorBoundary"]
    App --> Toaster
    EB --> Home["HomeRoute /<br/>host a room or join by code"]
    EB --> Room["RoomRoute /r/:code"]
    Room --> RSC["ResumeScreen<br/>(link from another device)"]
    Room --> NS["NameSheet<br/>(no identity yet)"]
    Room --> JR["JoinedRoom"]
    JR -->|"status lobby"| Lobby
    JR -->|"status playing,<br/>or final moment"| MS["MatchScreen"]
    JR -->|"status finished"| Results
    JR -->|"removed / closed"| Notice
    JR -->|"match in progress"| AS["Notice with AwaySeats<br/>(take your seat back)"]
    Lobby --> GS["GameSheet<br/>(pick a game)"]
    Lobby --> OF["OptionsForm"]
    Lobby --> IS["InviteSheet<br/>(link + QR)"]
    MS --> Plugin["game plugin Table<br/>(lazy, in Suspense +<br/>its own ErrorBoundary)"]
    MS --> Rules["plugin RulesSheet"]
    MS --> RSH["ResumeSheet<br/>(QR code for another device)"]
```

`JoinedRoom` chooses the screen from `room.status` alone. Because every client receives the same `RoomView`, every phone switches screen at the same moment.

## Client state

There are two stores, each with one job:

| Store | Holds | Fed by |
|---|---|---|
| **TanStack Query** | identity, the game list, server config, "my rooms", the join result | HTTP |
| **`roomStore` (Zustand)** | per-room `RoomView`, this seat's latest `MatchUpdate`, stream position (`epoch`, `seq`), removed and error flags, and the connection status | the WebSocket |

```mermaid
classDiagram
    class roomStore {
        +connection: idle|connecting|open|reconnecting|closed
        +wasConnected: bool
        +rooms: Map roomId to RoomEntry
        +subscribe(roomId, room)
        +unsubscribe(roomId)
        +sendAction(roomId, name, body) Promise
        +sendCommand(roomId, command) Promise
        +forget(roomId)
    }
    class RoomEntry {
        +RoomView room
        +MatchUpdate|null match
        +string epoch
        +number seq
        +removed
        +error
    }
    class RealtimeClient {
        +connect()
        +close()
        +send(message)
        +request(message) Promise
        +isOpen
    }
    roomStore o-- RoomEntry
    roomStore --> RealtimeClient : one socket per tab
    note for roomStore "reduceMessage(state, message) is pure:\nsubscribed, resync, room, match, removed, error"
```

`reduceMessage` is a pure function from state and message to changes, which is easy to test. A few rules it enforces:

- A `room` message for a **different match** drops the stored `MatchUpdate`. Starting a match sends the room first, then the first update, and the screen renders in between. Without this, the new table would be drawn for one frame from the old match's view (F1).
- `resync` clears the stored match, so the snapshot that follows is the truth.
- `subscribed`, `room` and `match` store the `epoch` and `seq`, which are sent back on the next subscribe.

## The realtime client

`RealtimeClient` keeps one WebSocket open per tab:

```mermaid
stateDiagram-v2
    [*] --> connecting : connect()
    connecting --> open : socket open, then onOpen resubscribes every room
    open --> reconnecting : close / error /<br/>no answer within 10 s of a ping /<br/>a request timed out
    reconnecting --> connecting : after backoff<br/>0.5 s, 1 s, 2 s ... up to 8 s
    open --> closed : close()
    closed --> [*]
```

- **Ping every 25 s**, so idle proxies and the tunnel don't close the socket.
- **Silence counts as a drop.** After a network change, an old TCP connection can stay "open" for minutes while nothing gets through. No reply within 10 s of a ping, or a request timing out after 10 s, triggers a reconnect (F3).
- **`request(message)`** adds a `requestId` and returns a promise resolved by the matching `result`. A failed `result` rejects with an `ApiError` carrying the server's `ErrorBody`.
- The URL is `ws(s)://<location.host>/api/realtime`, relative to the page, so it works the same through the tunnel.

## Joining a room

```mermaid
sequenceDiagram
    autonumber
    participant U as Player
    participant RR as RoomRoute
    participant Q as React Query
    participant API as Server HTTP
    participant RS as roomStore
    participant WS as Server WS

    U->>RR: open /r/ABCD2345
    RR->>Q: useIdentity()
    Q->>API: GET /api/identity
    alt 401, no name yet
        RR->>U: NameSheet
        U->>Q: save name
        Q->>API: POST /api/identity { displayName }
        API-->>Q: IdentityView + Set-Cookie play_id
    end
    RR->>Q: join query
    Q->>API: POST /api/rooms/join { code }
    API-->>Q: { room } (or wrong_status while a match is on: retried every 5 s)
    RR->>RS: subscribe(room.id, room)
    RS->>WS: open socket, then subscribe { roomId }
    WS-->>RS: subscribed, room (+ match)
    RS-->>RR: useRoomEntry(roomId) re-renders
    RR->>U: Lobby / MatchScreen / Results by room.status
```

### The host's own seat

The launcher opens `http://localhost:<port>/?hostToken=...`. `captureHostTokenFromUrl` runs before anything else: it removes the token from the address bar (so it isn't shared or left in history) and keeps it **in memory only**. `useHostTokenExchange` then calls `POST /api/identity/host`:

- **200**: the caller already had a name and is now the server host.
- **401**: the token is good, but there is no guest yet. The name sheet sends the token together with the name.
- **403**: the token is stale (the server restarted). It is dropped and the player carries on as a guest.

### Coming back into a match

A browser that lost its sign-in, such as when the tunnel came back on a new address, is a stranger to the room. There are two ways back:

- **From the page.** While a match is on, the refused join lists the seats whose players are away, and "Match in progress" offers them under "Were you playing?" (`AwaySeats`). Picking one and confirming calls `POST /api/rooms/take-seat`, and the match opens on that seat. The list is asked for again every 5 seconds, along with the join.
- **With a link from the host.** The launcher makes a one-time link for a player ([chapter 8](08-desktop-launcher.md#renderer)). It opens as the links below do, and brings back their name, saved options and other rooms as well.

The others at the table see a toast, "Jo is back in the game." or "Bob took over Mia's seat." (`describeSeatChanges`). The device that lost the seat sees "Your seat moved" and opens the room again only on a tap: by itself, a phone left on the table would take a new seat in the next lobby.

A link from the host also signs its player out everywhere else. A refused socket can't say why, so while the connection is down `RoomRoute` asks every 5 seconds who this device is, and shows the name sheet once the server no longer knows it.

### Continuing on another device

The phone button in the match's top bar opens `ResumeSheet`: a QR code of the room's invite link with a one-time code in it, `/r/K7Q4?resume=<playerId>.<random>`. While the sheet stays open it asks for a new code every 2.5 minutes, so the one on screen never expires.

On the device that opens the link, `captureResumeCodeFromUrl` takes the code off the address bar, as with the host token. `useResumeExchange` then settles who this device is before `RoomRoute` shows the name sheet or opens the room and its socket:

- **Nobody yet**: `POST /api/identity/resume` sets the guest's cookie, the identity is read again, and the room opens as them.
- **That guest already** (scanned twice, or an old link): straight in, and nothing is sent.
- **Another guest**: `ConfirmSheet` asks first, because that guest's cookie is the only way back to them. Cancelling leaves the code unspent.
- **A code that is no longer good**: a notice with the server's message.

Both devices then play the same seat. Voice chat has one session per player, so the newest device takes it over, and in PlayDeal only the device that made the last play ends the turn by itself (`useAutoEndTurn`).

## Game table plugins

`games/registry.js` lists one plugin per game. The **metadata** is plain data, available at once because the lobby needs it: name, length, pitch, summary, and option labels and ranges. The **drawn parts** load lazily:

```js
playdeal: {
    id: 'playdeal', name: 'PlayDeal', length: 'about 20 min',
    pitch: '...', summary: '...',
    options: { startingHandSize: { label: 'Starting hand', min: 1, max: 10 }, ... },
    load: () => import('./playdeal/index.jsx'),   // { Table, RulesSheet, Thumbnail }
}
```

`useGamePlugin(gameId)` wraps each part in a `React.lazy` made once per game. A game the server hosts but the client has no plugin for (Climb) is left out of the picker (`pickableGames`).

### The plugin contract

```mermaid
classDiagram
    class GamePlugin {
        <<module>>
        +Table(match, room, players, me, sendCommand, readOnly, onPlayedThrough)
        +RulesSheet(open, onOpenChange)
        +Thumbnail()
        +OptionsEditor(gameId, options, defaultOptions, onChange)
    }
    class MatchScreen {
        +useMatchCues(match)
    }
    MatchScreen --> GamePlugin : renders Table in Suspense
```

- `MatchScreen`'s top bar is the same for every game. It has a `ReloadButton`, because browsers inside other apps (Messenger) may have no reload of their own. Its last button, `FullScreenButton`, puts the whole page in full screen, so that sheets and toasts still show. It is left out where the browser doesn't support that (iPhones, mostly).
- `Table` draws `match.view` and offers `match.legalMoves`. It calls `sendCommand(command)`, which rejects on a refusal, so the table can react itself.
- A table that plays events back over time calls `onPlayedThrough(match.commandCount)` once it has caught up (ui-kit's `usePlaybackQueue` does this). That lets the results screen wait for the final moment, such as the winning animation. A table that never calls it is held for a short cap instead (`useFinalMoment`).

- `OptionsEditor` is optional (`hasOptionsEditor: true` in the registry). The generated `OptionsForm` skips options that are objects or have a `describe` hint, and this edits them. `describe(options, defaultOptions)` puts such an option into words for the lobby, where everyone sees what the host changed. PlaySkip's editor is its deck gallery.

### PlaySkip's decks

A deck is a preset of the options `{ stepCards, deck }`. The player's decks and the room are separate: the gallery (`DeckGallery.jsx`, `useDecks.js`) saves, renames, copies and deletes decks, and the room plays one of them.

- **The editor works on a draft** (`DeckEditor.jsx`). It reaches the server when it is saved, and the room only with "Save and use" or when the room already plays that deck.
- **Decks are compared by the cards they deal** (`dealtCards` in `decks.js`), not by what is stored. `stepCards` follows from the deck: it is on exactly when the deck has special cards besides the +1. An older deck with `stepCards` off doesn't deal those it lists, and one that counts `WILD` deals +1s.
- If no deck has the room's cards, such as after deleting the deck in use, the gallery shows them as an unsaved deck.
- `deckBalance.js` has the advice on unbalanced decks.

### Inside a table (PlayDeal)

```mermaid
flowchart LR
    MU["MatchUpdate<br/>view, events,<br/>legalMoves"] --> Model["model/<br/>cards, table, words,<br/>narrate, targeting, picks"]
    Model --> Story["useTableStory<br/>log lines, big moments,<br/>playback queue, cues"]
    Model --> Input["useTableInput<br/>selection, glowing targets,<br/>confirm bar, picks sheet"]
    Story --> UI["components/<br/>Opponents, Centre, MyTable,<br/>HandFan, ActionBar, Sheets, Overlays"]
    Input --> UI
    Input -- "commandForServer(move.command)<br/>(drops playerId)" --> Send["sendCommand"]
```

- **Targeting is driven by legal moves.** Selecting a card makes every `target` of every move with that `source` glow. Tapping one finishes the move. Moves aimed at other players wait on a confirm bar, and moves with `picks` open a sheet.
- **Narration** turns each update's redacted events into log lines and "big moments" (a win, a takeover, a completed set, a "No"), played one after another through the playback queue.
- **`model/picks.js` mirrors one server rule** (the payment total) so the sheet can explain a problem before sending. The server still decides.

PlaySkip and PlayFlip follow the same pattern with their own model, hooks and components. A PlaySkip ± has two moves onto each build pile, and a ×÷ onto each that isn't empty, so while one is selected or dragged each of those piles is split into two halves, each a button and a drop place of its own (`build:2:MINUS` and `build:2:PLUS`, see `targeting.js`). In PlaySkip a player who is asked to approve an undo, or who has just discarded and can ask for the card back, has legal moves in somebody else's turn, so its table and its cues (`cues` in the registry) tell whose turn it is from `view.turn.playerId`, not from having moves.

PlaySkip's table doesn't wait for the server between plays. A card is drawn on its pile as soon as it is put there, and the next one can be played from what is drawn (`onTheirWay.js`). `useCommandSender` still sends one command at a time: a play that waits goes out once the one before is accepted and the server's new `legalMoves` have it. If a play fails, it and all those waiting go back.

## Voice chat

Voice chat belongs to the room, not to a game, so it lives in the shell (`src/voice/`) and carries on between the lobby, the match and the results. A game opts in with one flag in its registry entry, `voice: true` (PlayFlip has it). The host can override the flag either way with the "Voice chat" switch in the game sheet (`setVoice`). The rule is `isVoiceOn(room, plugin)` in `voiceLogic.js`.

```mermaid
flowchart LR
    RR["RoomRoute<br/>useVoiceRoom(room)<br/>VoiceAudio"] --> VS["voiceStore (Zustand)<br/>status, session, mic, deafen,<br/>local mutes, speaking, peers"]
    VB["VoiceButton + VoiceSheet<br/>(top bars)"] --> VS
    VS --> Mesh["VoiceMesh<br/>one RTCPeerConnection per other phone"]
    VS --> Meter["SpeakingMeter<br/>Web Audio levels"]
    VS -- "voiceJoin / voiceLeave / voiceSignal" --> RS["roomStore socket"]
    T["a game table"] -- "useVoice()" --> VS
```

- **Joining is opt-in** (the mic button, "Join voice chat (mic on)"), then the mic is open. The store gets the mic and `GET /api/voice/ice-servers` together, takes a session with `voiceJoin`, and connects to every other session in `room.voice.participants`. Mic and deafen reset on every join; the players this phone muted are remembered per player id in `localStorage` (`play.voice`).
- **Muting.** "Mute my mic" and "Deafen" (which also mutes the mic) are this phone's. "Mute" next to a player silences them on this phone only. The host also gets "Mute for all" (`voiceMute`), which every phone obeys: the muted phone disables its mic track and the others mute that player's `<audio>`.
- **Reconnects.** When the socket comes back from reconnecting, the store takes a fresh session and rebuilds the mesh. If the room stops listing this phone's session (voice turned off, a newer tab took over), voice ends here with a toast.
- **Tables.** `useVoice()` returns `{ isOn, speakingIds, mutedIds, hostMutedIds }`. A table may ring whoever is talking (PlayFlip passes `speaking` and `voiceMuted` to ui-kit's `Avatar`); it doesn't have to, since the lobby seats and the voice sheet show the same.

To add voice to another game: set `voice: true` in its registry entry, and optionally read `useVoice()` in its table.

## `@play/ui-kit`

The shared design system, used by the web client. The launcher uses its styles, and none of its components ([chapter 8](08-desktop-launcher.md#renderer)):

| Area | Exports |
|---|---|
| Tokens and styles | `tokens.js`, `tailwind.preset.js`, `styles.css` |
| Surfaces | `pk-room` (on `<body>` in `index.html`), `glass`, `well`, `btn-primary`, `btn-ghost`, `icon-btn`, and the variables behind them (`--glass-fill`, `--well-fill`, `--raised-fill`...) |
| Components | `Card`, `Pile`, `Hand`, `Zone`, `Seat`, `Avatar`, `TurnTimerRing`, `Sheet`, `GameTheme`, `TurningCard`, `CardRow`, `AnimatedNumber`, `MomentBanner`, `FullScreenMoment` |
| Motion | `MOTION_PRESETS`, `ZoneTransitionProvider`, `useCardAnchor`, `useZoneAnchor`, `planFlights` (cards flying between zones from `cardMoved` events), `usePlaybackQueue`, `useIsMotionReduced` |
| Feedback | `SHELL_CUES`, `cueFor`, `playCue`, `playCuesFor`, `playSound`, `vibrate`, feedback settings (sound and haptics on or off) |

ui-kit owns how a surface looks, and `apps/web/src/styles/app.css` its size and type. `app.css` loads after `ui-kit.css`, so a background, border colour or shadow set there would win over ui-kit's: only what ui-kit doesn't have, such as `.pill`, `.field`, `.game-tile` and `.qr-card`, sets its own. A game's stylesheet builds its panels, buttons and wells from the same variables, in the game's own colour (`playdeal.css`, `playflip.css`, `playskip.css`). The [ui-kit README](../../packages/ui-kit/README.md#surfaces-stylescss) describes each surface.

```mermaid
sequenceDiagram
    participant MS as MatchScreen
    participant T as Table
    participant PQ as usePlaybackQueue
    participant ZT as ZoneTransitions

    MS->>MS: playCuesFor(events) (shared cues: turn chime, request opened)
    MS->>T: match (new MatchUpdate)
    T->>PQ: enqueue moments from events
    T->>ZT: planFlights(cardMoved events): cards animate between anchors
    PQ-->>T: each moment plays for its own time
    PQ-->>MS: onPlayedThrough(commandCount)
```
