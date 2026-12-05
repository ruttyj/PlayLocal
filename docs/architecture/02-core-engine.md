# 2. Game engine: `@play/core`

`packages/core` is the game-agnostic kernel every game is built on. It has no I/O: no network, no database, no clock, no `Math.random`. It gives a game:

- a **contract** (`GameDefinition`) the server can drive without knowing any rules,
- a **runtime** (`GameRuntime`) that is the only way into a match's state,
- **building blocks** for the rules: actions with guards, a phase machine, zones with declared visibility, cards, response windows (requests), and a seeded RNG.

Public API (`packages/core/src/index.js`):

| Group | Exports |
|---|---|
| Runtime | `defineGame`, `defineActions`, `definePhases`, `runCommand`, `checkCommand`, `makeMove`, `GameRuntime` |
| Rules | `error`, `succeed`, `fail`, `runGuards`, `EventLog`, `CoreErrors`, `CoreEvent` |
| Cards and zones | `Card`, `viewCard`, `CardStore`, `buildCards`, `combineDecks`, `ZoneStore`, `defineZones`, `Visibility`, `PlayerStore` |
| Requests | `Request`, `RequestStatus`, `RequestStore`, `requestGuards` |
| Utilities | `RandomNumberGen` |
| Testing (`@play/core/testing`) | `findBadMoves`, `findMovesThatFailToDispatch`, `playRandomMoves`: hold a game to the promise that every legal move dispatches |

## Class diagram

```mermaid
classDiagram
    direction LR

    class GameDefinition {
        <<frozen object>>
        +string id
        +string name
        +number|string version
        +number minPlayers
        +number maxPlayers
        +Object defaultOptions
        +ActionRegistry actions
        +PhaseMachine phases
        +validateOptions(options, ctx) string|null
        +setup(players, options, rng) State
        +view(state, playerId) Object
        +legalMoves(state, playerId) Move[]
        +legalActions(state, playerId) string[]
        +outcome(state) Outcome|null
        +redactEvents(events, playerId) GameEvent[]
    }

    class GameRuntime {
        -GameDefinition _definition
        -State _state
        -Object _match
        -Command[] _commandLog
        +create(definition, players, options, seed)$ GameRuntime
        +load(definition, saved)$ GameRuntime
        +dispatch(command) Result
        +check(command) Error|null
        +view(playerId) Object
        +legalMoves(playerId) Move[]
        +legalActions(playerId) string[]
        +outcome() Outcome|null
        +save() SavedMatch
    }

    class ActionRegistry {
        +get(type) Action|null
        +has(type) bool
        +types() string[]
    }

    class Action {
        <<object>>
        +string type
        +Guard[] guards
        +apply(state, command, events)
    }

    class PhaseMachine {
        +guard(state, command) Error|null
        +current(state) string|null
        +position(state) Position
        +allowedActions(state) string[]
        +mentionedActionTypes() string[]
        +settle(state, before, events)
    }

    class ZoneLayout {
        +redactEvents(events, viewerId)
        +addSharedZones(zones)
        +addPlayerZones(zones, playerId)
        +playerZoneIds(kind, playerId)
        +visibilityOf(zoneId)
        +ownerOf(zoneId)
        +isHiddenFrom(zoneId, viewerId)
        +viewZone(table, zoneId, viewerId)
        +viewFor(table, viewerId)
    }

    class ZoneStore {
        +addZone(zoneId)
        +removeZone(zoneId)
        +zoneIds() string[]
        +zoneIdsOfKind(kind)
        +whereIs(cardId)
        +cardsIn(zoneId)
        +count(zoneId)
        +topCard(zoneId)
        +move(cardId, toZoneId, events)
        +shuffle(zoneId, rng)
    }

    class CardStore {
        +get(id) Card
        +all() Card[]
        +ids() number[]
        +definitionsInPlay()
    }

    class Card {
        +number id
        +string key
        +Object definition
        +hasTag(tag) bool
    }

    class RequestStore {
        +create(fields) Request
        +get(id) Request
        +all() Request[]
        +awaiting(playerId) Request[]
        +hasUnresolved() bool
    }

    class Request {
        +number id
        +string kind
        +PlayerId authorId
        +PlayerId targetId
        +Object payload
        +bool contestable
        +PlayerId[] contests
        +RequestStatus status
        +whoMustRespond() PlayerId|null
        +contest(playerId)
        +accept()
        +expire()
        +close()
        +isUnresolved() bool
    }

    class EventLog {
        +emit(type, data)
        +flush() GameEvent[]
    }

    class RandomNumberGen {
        +getSeed()
        +rand() number
        +randIntBetween(min, max)
        +uniformBelow(size)
    }

    GameRuntime --> GameDefinition : drives
    GameDefinition *-- ActionRegistry
    GameDefinition *-- PhaseMachine
    ActionRegistry o-- Action
    GameDefinition ..> ZoneLayout : redactEvents / view use
    ZoneLayout ..> ZoneStore : reads
    CardStore o-- Card
    RequestStore o-- Request
    GameRuntime ..> EventLog : one per dispatch
    GameRuntime ..> RandomNumberGen : seeds setup
```

The game's **state** is whatever object the game's `setup` returns. Core doesn't define it. By convention a game's state holds a `ZoneStore`, a `CardStore`, a `PlayerStore`, a `RequestStore` and the `RandomNumberGen` it was given, plus its own fields (turn, scores and so on).

## The `GameDefinition` contract

`defineGame(definition)` checks a definition and returns it frozen, with the optional functions filled in. It throws on:

- unknown fields (so a misspelt `legalAction` fails loudly),
- a missing `id`, `name` or `version`,
- bad player counts,
- missing required functions (`setup`, `view`, `legalMoves`, `outcome`),
- `actions` not built by `defineActions`, or `phases` not built by `definePhases`,
- a phase that allows a command type no action handles.

| Field | Role |
|---|---|
| `id`, `name`, `version` | Identity. Saves carry `gameId` and `version`. A save only loads on the same version, so **bump `version` whenever a rules change could make an old command log replay differently.** |
| `minPlayers`, `maxPlayers` | Checked by `GameRuntime.create` and by the server before starting. |
| `defaultOptions` | Every option the game takes. Unknown options are refused. |
| `validateOptions(options, { playerCount? })` | Returns a problem string or `null`. `playerCount` is absent when the lobby checks options before the players are known. |
| `setup({ players, options, rng })` | Builds the starting state. **All randomness must come from `rng`.** |
| `actions` | `defineActions([...])`: one `{ type, guards, apply }` per command type. |
| `phases` | `definePhases({...})`: a phase machine derived from the state. |
| `view(state, playerId)` | What one player may see, as plain JSON that shares nothing with the live state. |
| `legalMoves(state, playerId)` | Every move the player may make now (see [Moves](#legal-moves)). |
| `legalActions(state, playerId)` | Command types the player may send now. Defaults to the distinct types in `legalMoves`. |
| `outcome(state)` | `null` while the game is on, then `{ winners, scores? }`. |
| `redactEvents(events, playerId)` | The events of one dispatch as one player may see them. Defaults to all events. Usually `zoneLayout.redactEvents`. |

Player ids inside a game are **seat numbers**: positive integers chosen by the host (the server uses the room seat, 1..n). Turn order is the order of `players`.

## `GameRuntime`

One match of one game. It is the only way into a match's state.

```mermaid
sequenceDiagram
    participant Host as Host (server / test)
    participant RT as GameRuntime
    participant Def as GameDefinition
    participant PM as PhaseMachine

    Host->>RT: GameRuntime.create(def, { players, options, seed })
    RT->>RT: checkPlayers, checkSeed
    RT->>Def: validateOptions(defaults + options, { playerCount })
    RT->>Def: setup({ players, options, rng })
    Def-->>RT: state
    RT->>PM: settle(state, null, new EventLog())
    Note over RT: events from setup are dropped:<br/>clients read the first view instead
    RT-->>Host: runtime

    Host->>RT: dispatch(command)
    RT->>RT: runCommand(def, state, command)
    alt accepted
        RT->>RT: push JSON copy of command to _commandLog
        RT-->>Host: { ok: true, events }
    else refused
        RT-->>Host: { ok: false, error: { code, message, details? } }
    end

    Host->>RT: save()
    RT-->>Host: { gameId, version, options, seed, players, commands }
```

- `create` throws on a bad player list, seed or options. The server checks these first, so a throw here is a programming error.
- `load(definition, saved)` checks `gameId` and `version`, calls `create` with the saved seed, then replays every command. It throws if any command is refused (the rules changed without a version bump).
- `save()` must **never** be sent to a client: replaying it reveals every hidden card.
- `getStateForTests()` exposes the live state for test setup only.

## The dispatch pipeline

`runCommand(definition, state, command)` is the heart of the engine. `GameRuntime.dispatch` is `runCommand` plus the command log. It is exported on its own for harnesses that hold their own state (PlayDeal's lobby-driven test harness, `PlayDealGame`).

```mermaid
flowchart TD
    A["command arrives"] --> B{"is it a plain object?"}
    B -- no --> R1["refuse BAD_COMMAND"]
    B -- yes --> C{"outcome(state) !== null?"}
    C -- yes --> R2["refuse GAME_OVER"]
    C -- no --> D{"actions.get(command.type)"}
    D -- none --> R3["refuse UNKNOWN_ACTION"]
    D -- found --> E["runGuards(action.guards, state, command)<br/>in order, stop at first error"]
    E -- error --> R4["refuse with the guard's error<br/>(state untouched)"]
    E -- all null --> F["before = phases.position(state)"]
    F --> G["action.apply(state, command, events)"]
    G --> H["phases.settle(state, before, events)"]
    H --> I["succeed(events.flush())"]
```

Guarantees:

- **Guards only read.** A refused command leaves the state exactly as it was, and isn't logged.
- **Guard order is part of the rules.** It decides which error a player sees first (for example "not your turn" before "wrong phase").
- **`apply` may rely on its guards.** It only runs once every guard has passed, so it does not re-check.
- `checkCommand` runs the same refusal checks without applying, for "would this be accepted?".

The result shape is always one of:

```js
{ ok: true,  events: [{ type, ...fields }, ...] }
{ ok: false, error: { code, message, details? } }
```

Error codes a player can trigger are listed in `CoreErrors` (`NOT_YOUR_TURN`, `WRONG_PHASE`, `CARD_NOT_THERE`, `BAD_TARGET`, `REQUEST_NOT_OPEN` and so on). Each game spreads them into its own error list. Programming errors throw instead of returning a code.

## Phases

A game's phases are **declared as data and derived from the state**, never stored. That way the phase can't drift out of step with the cards.

```js
definePhases({
    phaseOf(state)  // -> current phase name, or null outside the phased part of the game
    turnOf(state)   // -> whose turn it is, or null (optional)
    phases: [
        { name, allowedActions: ['commandType', ...], onEnter?(state, events) },
    ],
})
```

The game's **position** is `{ playerId: turnOf(state), phase: phaseOf(state) }`.

After every accepted command, `settle` does two things:

1. **Runs `onEnter` hooks** each time the position moves (a new phase, or a new player's turn in the same phase). `onEnter` usually changes the facts so the game moves on, for example a `done` phase whose `onEnter` starts the next turn. Entering a phase without `onEnter` stops the chain. More than 100 entries in one settle throws, because that means the phases keep moving each other on forever.
2. **Emits one `phaseChanged { playerId, phase }`** when the final position differs from the position before the command. Positions passed through on the way aren't reported.

```mermaid
sequenceDiagram
    participant RC as runCommand
    participant PM as PhaseMachine.settle
    participant G as Game hooks

    RC->>PM: settle(state, before, events)
    loop until position stops moving
        PM->>PM: now = position(state)
        alt now == last, or phase is null
            PM-->>PM: stop
        else phase has onEnter
            PM->>G: onEnter(state, events)
            G-->>PM: facts changed
        else no onEnter
            PM-->>PM: stop
        end
    end
    alt final position != before
        PM->>RC: emit phaseChanged { playerId, phase }
    end
```

`allowedActions` is the one statement of which command types each phase takes. `legalActions` reads it, and `phases.guard` turns it into a guard that refuses with `WRONG_PHASE`. The runtime does not enforce it by itself: each action puts `phases.guard` where it belongs in its guard list.

## Zones, visibility and redaction

Every card is in **exactly one zone**. `ZoneStore.move` is the only way a card changes place, so a card can't be lost or be in two places. Zone ids are strings: a plain name for a shared zone (`deck`), or `kind:id` for one of many (`hand:2`, `discard:2:3`). A zone's **kind** is its id up to the first `:`.

`defineZones` declares every kind, who may see into it, and which zones exist from the start:

```js
defineZones({
    deck:       { visibility: 'hidden' },                        // 'deck'
    build:      { visibility: 'public', count: 4 },              // 'build:1'..'build:4'
    hand:       { visibility: 'owner', perPlayer: true },        // 'hand:<playerId>'
    stock:      { visibility: 'topCard', perPlayer: true },      // 'stock:<playerId>'
    collection: { visibility: 'public', dynamic: true },         // made by the game as needed
})
```

| Visibility | Who sees what |
|---|---|
| `public` | everyone sees every card |
| `owner` | the owner sees every card; everyone else sees the count (perPlayer only) |
| `hidden` | everyone sees only the count |
| `topCard` | everyone sees the top card and the count |

The same declaration drives **views** and **event redaction**, so who-sees-what is stated once:

- `viewZone` returns `{ count, cards }`, `{ count, top }` or `{ count }`.
- `redactEvents(events, viewerId)`:
  - a `cardMoved` between two places the viewer can't see is sent **with `cardId: null`**, because card ids are handed out in deck order and an id would give the card away. Leaving a `topCard` zone counts as seen.
  - an event that names a `zoneId` hidden from the viewer is **dropped entirely**, since even a redacted copy would say what kind of card is hidden there.
  - everything else passes through.

```mermaid
flowchart LR
    E["one dispatch's events<br/>(unredacted)"] --> R1["redactEvents(events, seat 1)"]
    E --> R2["redactEvents(events, seat 2)"]
    E --> R3["redactEvents(events, seat n)"]
    R1 --> S1["seat 1's update"]
    R2 --> S2["seat 2's update"]
    R3 --> S3["seat n's update"]
```

## Requests (response windows)

A **request** is one player asking another for something, with the match waiting until it is answered. A rent card opens one request per opponent. A card that makes its player pick a victim opens one on that player. A *contestable* request can be contested back and forth (a "No", which can itself be answered with a "No").

```mermaid
stateDiagram-v2
    [*] --> open : RequestStore.create
    open --> open : contest(playerId)<br/>answer passes to the other side
    open --> agreed : accept() with an even number of contests
    open --> cancelled : accept() with an odd number of contests
    open --> expired : expire() (window closed unanswered)
    agreed --> closed : close() once the game carried it out
    cancelled --> [*]
    expired --> [*]
    closed --> [*]
```

`whoMustRespond()` is the target when the number of contests is even, and the author when it is odd. `isUnresolved()` is true for `open` and `agreed`: in both, the match waits. Which commands answer a request is up to the game (its guards and legal moves). `requestGuards(state => state.requests)` returns reusable guards, to be listed in this order: `requestExists`, `requestIsOpen`, `isWhoMustRespond`, `requestIsContestable`.

## Legal moves

`legalMoves(state, playerId)` lists every move the player may make now. Each `Move` holds a **complete command** that `dispatch` accepts as it stands, plus hints for a "select a card, then tap where it goes" UI. `makeMove(...)` builds one and leaves unused fields out, so the move stays plain JSON.

```js
{
    command:   { type: 'bankCard', playerId: 2, cardId: 17 },  // complete
    label:     'Bank',                                         // short verb for a button
    source:    { zoneId: 'hand:2', cardId: 17 },               // what is selected first
    targets:   [{ area: 'bank' }],                             // what is tapped after, in order
    requestId: 4,                                              // the request it answers, if any
    picks:     [{ field: 'cardIds', kind: 'cards', options: [...], min, max, ...rules }],
}
```

`picks` names command fields the player may fill in differently from the suggestion (for example which cards to pay with). `@play/core/testing` (`packages/core/src/testing/legalMoveChecks.js`) holds every game to this promise. A game's tests drive seeded matches with `playRandomMoves`, which checks every player's moves before each command (`findBadMoves`, using `runtime.check`) and, every so often, really dispatches each move on a replayed copy of the match (`findMovesThatFailToDispatch`).

## Determinism and replay

Matches are event-sourced, which only works because games are deterministic:

- All randomness comes from the `RandomNumberGen` handed to `setup` (kept in the state, so later shuffles use it too).
- The RNG is seeded by text, so `seed` must be a string or a finite number. With no seed the runtime picks a random one, and `save()` still records it.
- Commands are stored as JSON copies exactly as the runtime accepted them.

```mermaid
flowchart LR
    S["save()<br/>{ gameId, version, options,<br/>seed, players, commands }"] --> L["GameRuntime.load"]
    L --> C["create(def, players, options, seed)<br/>same deal, same shuffle"]
    C --> RP["dispatch each command in order"]
    RP --> OK{"all accepted?"}
    OK -- yes --> RT["identical runtime"]
    OK -- no --> X["throw: save doesn't replay<br/>(rules changed without a version bump)"]
```

One limit: core's state holds class instances and the live RNG, with no serialise/restore. So a "snapshot" on the server is a `save()` (seed and commands so far), and rebuilding is still a full replay from the seed. See [Data model](05-data-model.md#snapshots).
