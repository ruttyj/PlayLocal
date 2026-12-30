# 3. Game packages

Each game is its own workspace package under `games/`, named `@play/game-<name>`. A game package:

- depends only on `@play/core`,
- exports one frozen `GameDefinition` (built with `defineGame`) that the server registers,
- does no I/O and gets all randomness from the RNG `setup` is given,
- keeps its rules tests next to it in `tests/`.

| Package | Folder | Export | Players | Version |
|---|---|---|---|---|
| `@play/game-playdeal` | `games/playdeal` | `playDeal` (and `PlayDealGame`, a test harness) | 2–5 | 2 |
| `@play/game-playskip` | `games/playskip` | `playSkip` | 2–6 | 3 |
| `@play/game-playflip` | `games/playflip` | `playFlip` | 2–8 | 2 |
| `@play/game-example` | `games/_example` | `climb` | 2–4 | 2 |

## The anatomy of a game

Every game follows the same shape, even though the folder layout varies with size.

```mermaid
flowchart TB
    subgraph Pkg["games/NAME/src"]
        direction TB
        Index["index.js<br/>public exports"]
        Def["NAME.js<br/>defineGame({...})"]
        Cards["cards / table.js<br/>card definitions, deck list"]
        Zones["zones (defineZones)<br/>who sees what"]
        State["state / setup<br/>builds the starting state"]
        Actions["actions (defineActions)<br/>{ type, guards, apply } per command"]
        Phases["phases (definePhases)<br/>phaseOf, turnOf, onEnter hooks"]
        Rules["rules / guards<br/>shared checks and helpers"]
        View["view<br/>per-player plain JSON"]
        Legal["legalMoves<br/>every move a player may make"]
        Outcome["outcome<br/>winners, scores"]
    end
    Core["@play/core"]

    Index --> Def
    Def --> State
    Def --> Actions
    Def --> Phases
    Def --> View
    Def --> Legal
    Def --> Outcome
    Def -- "redactEvents" --> Zones
    State --> Cards
    State --> Zones
    Actions --> Rules
    Phases --> Rules
    View --> Zones
    Legal --> Rules
    Pkg --> Core
```

How the pieces work together when one command arrives:

```mermaid
sequenceDiagram
    participant RT as GameRuntime
    participant A as action
    participant G as guards
    participant S as state (ZoneStore, ...)
    participant PM as phases
    participant E as EventLog

    RT->>G: each guard(state, command)
    G-->>RT: null (all pass)
    RT->>A: apply(state, command, events)
    A->>S: zones.move(cardId, to, events)
    S->>E: emit cardMoved { cardId, from, to }
    A->>E: emit game events
    RT->>PM: settle(state, before, events)
    PM->>S: onEnter hooks (e.g. start next turn)
    PM->>E: emit phaseChanged
    RT-->>RT: events.flush()
```

## PlayDeal in depth

PlayDeal is the largest game. Players bank money, lay properties into districts, and play action cards to charge rent, collect debts, steal or swap properties, or take a whole set. Any request can be answered with a "No", which can itself be answered with another "No". The first player to complete `setsToWin` districts wins.

### Source layout

```
games/playdeal/src/
  index.js            exports playDeal (the definition) and PlayDealGame (lobby-driven test harness)
  playDeal.js         defineGame: options, setup, outcome, wiring
  PlayDealGame.js     a harness with a lobby (joinGame / startGame) that the rules tests use
  protocol/           Command, Event, Errors, Stage: names shared with the client
  cards/              definitions.js (every card), decks.js (deck lists), propertySets.js (districts)
  state/              GameState, Card, CollectionStore, Request, zones (defineZones)
  actions/            one file per command: { type, guards, apply }
  abilities/          one module per action-card effect, looked up by playAction
  rules/              phases, turns, guards, collections, payment, requests, legalActions, legalMoves
  views/buildView.js  the per-player view
```

### Class diagram

```mermaid
classDiagram
    direction LR

    class GameState {
        +Object settings
        +Object setup
        +RandomNumberGen rng
        +CardStore cards
        +ZoneStore zones
        +PlayerStore players
        +CollectionStore collections
        +RequestStore requests
        +Turn|null turn
        +Status status
    }

    class Turn {
        <<object>>
        +PlayerId playerId
        +bool hasDrawn
        +number actionsUsed
        +bool wantsToEnd
    }

    class Status {
        <<object>>
        +Stage stage
        +PlayerId|null winnerId
    }

    class CollectionStore {
        property sets on the table
    }

    class Ability {
        <<module>>
        +string name
        +Guard[] guards
        +apply(state, command, card, events)
        +string augmentTag
        +Object agreedEffects
        +moveOptions(state, playerId, card)
    }

    class PlayAction {
        <<action>>
        type = playAction
    }

    GameState *-- Turn
    GameState *-- Status
    GameState *-- CollectionStore
    GameState *-- "1" CardStore
    GameState *-- "1" ZoneStore
    GameState *-- "1" RequestStore
    PlayAction ..> Ability : abilityFor(card)
```

### Zones

```js
defineZones({
    deck:       { visibility: 'hidden' },                  // face-down draw pile
    active:     { visibility: 'public' },                  // the latest play, its augments and "No"s
    discard:    { visibility: 'public' },
    hand:       { visibility: 'owner',  perPlayer: true }, // only the owner sees the cards
    bank:       { visibility: 'public', perPlayer: true },
    collection: { visibility: 'public', dynamic: true },   // one property set; made and removed as sets form
    pending:    { visibility: 'public', dynamic: true },   // property cards paid on a request, waiting to be placed
})
```

### Turn phases

The phase is worked out from facts about the turn (`rules/phases.js`, `currentPhase`):

```mermaid
stateDiagram-v2
    direction LR
    [*] --> draw : startPlaying / next turn
    draw --> action : drawCards (hasDrawn)
    action --> responses : an action card opens requests
    responses --> action : every request resolved
    action --> discard : endTurn, hand over the limit
    action --> done : endTurn, hand within the limit
    discard --> done : discard down to maxHandSize
    done --> draw : onEnter startNextTurn<br/>(next player)
    action --> [*] : a win (stage = finished)
    responses --> [*] : a win
```

| Phase | How it is derived | Allowed commands |
|---|---|---|
| `draw` | `!turn.hasDrawn` | `drawCards` |
| `action` | drawn, no unresolved request, `!turn.wantsToEnd` | `bankCard`, `playProperty`, `moveProperty`, `flipWild`, `playAction`, `addBuilding`, `endTurn` |
| `responses` | `requests.hasUnresolved()` | `sayNo`, `giveIn`, `pay`, `placeProperty` |
| `discard` | `wantsToEnd` and over `maxHandSize` | `discard` |
| `done` | `wantsToEnd` and within the limit | none; `onEnter: startNextTurn` |

`done` is transient: entering it starts the next player's turn in the same dispatch, so clients only ever see one `phaseChanged`, to the next player's `draw`.

### Actions and guards

Each command is one file in `actions/`, made of reusable guards from `rules/guards.js`. For example, `bankCard`:

```js
export default {
    type: Command.BANK_CARD,
    guards: [
        isPlaying,
        isTurnOwner,          // "not your turn" before "wrong phase"
        turnPhases.guard,     // WRONG_PHASE unless the phase allows bankCard
        hasActionsLeft,
        cardIsIn('hand'),
        cardHasTag('bankable'),
    ],
    apply(state, command, events) {
        state.zones.move(command.cardId, `bank:${command.playerId}`, events);
        useAction(state, events);
    },
};
```

`actions/index.js` builds two registries: `matchActions` (what the hosted game uses), and `lobbyAndMatchActions`, which adds `joinGame` and `startGame` for the `PlayDealGame` test harness. A hosted match is set up with its players directly, so it has no lobby commands.

### Abilities: action-card effects

A card's definition names its ability (`{ ability: { name, ...settings } }`). `playAction` looks the module up in `abilities/index.js`, runs its own guards and then the ability's, moves the card (and any augments, such as rent boosts) to `active`, uses the action, then calls `ability.apply`.

| Ability | What it does | Opens request kind |
|---|---|---|
| `drawCards` | draw extra cards | none |
| `collectValue` | one or all players pay a fixed amount | `payValue` |
| `chargeRent` | charge rent on a district (augments can raise it) | `payValue` |
| `stealProperty` | take one property from a set that isn't complete | `stealProperty` |
| `swapProperty` | swap one of yours for one of theirs | `swapProperty` |
| `stealCollection` | take a complete set | `stealCollection` |

An ability may declare `agreedEffects: { [requestKind]: (state, request, events) }`. That's what happens when the target gives in to a non-payment request. Payments are settled by `pay` instead. `moveOptions(state, playerId, card)` lists every way the card can be played now, and `rules/legalMoves.js` turns those into `Move`s.

### A request round trip ("Debt Call" answered with "No", then "No" again)

```mermaid
sequenceDiagram
    autonumber
    participant A as Author (seat 1)
    participant T as Target (seat 2)
    participant G as PlayDeal rules
    participant R as Request 7 (payValue)

    A->>G: playAction { cardId: debtCall, targetId: 2 }
    G->>R: open (author 1, target 2, contestable)
    Note over G: phase becomes responses
    T->>G: sayNo { requestId: 7, cardId: no1 }
    G->>R: contest(2): whoMustRespond = author
    A->>G: sayNo { requestId: 7, cardId: no2 }
    G->>R: contest(1): whoMustRespond = target
    T->>G: pay { requestId: 7, cardIds: [...] }
    G->>R: accept(): even contests, so agreed
    G->>G: transferPayment: money to bank:1,<br/>properties to pending:7
    A->>G: placeProperty { requestId: 7, cardId, ... }
    G->>R: close() once nothing is pending
    Note over G: no unresolved requests,<br/>so phase goes back to action
```

Payment rules (`rules/payment.js`) say you pay from your bank and your districts, never your hand. No change is given, and every card handed over must be needed.

### Views

`views/buildView.js` builds plain JSON that shares nothing with the live state:

```
viewerId, hand: [card]                       the viewer's own hand
players: [{ id, handCount, bank, collections: [{ id, set, isComplete, cards }] }]
deckCount, active, discard, pending: [{ requestId, cards }]
requests: [{ id, kind, authorId, targetId, sourceCardId, payload, contestable,
             status, respondentId, allowedResponses }]
turn: null | { playerId, hasDrawn, actionsUsed, wantsToEnd, phase }
status: { stage, winnerId }, settings
definitions: { CARD_KEY: definition }, propertySets
```

Card definitions travel **in the view** (`definitions`, `propertySets`), so the client draws and names cards without keeping its own copy of the rules.

## PlaySkip

Build four shared piles from 1 to 12 using your hand, the top of your stock, and your discard piles. A +1 goes on any pile and counts as the next number. The first player to empty their stock wins.

```js
defineZones({
    deck:    { visibility: 'hidden' },
    build:   { visibility: 'public',  count: 4 },                   // build:1..build:4
    hand:    { visibility: 'owner',   perPlayer: true },
    stock:   { visibility: 'topCard', perPlayer: true },            // only the top card shows
    discard: { visibility: 'public',  dynamic: true },              // discard:<id>:1.., as many as the host chose; made in setup
})
```

```mermaid
stateDiagram-v2
    direction LR
    [*] --> draw
    draw --> play : onEnter drawForTurn<br/>(fill hand)
    play --> play : playCard /<br/>askUndo / answerUndo
    play --> done : discard / endTurn
    done --> draw : onEnter finishTurn<br/>(next player)
    play --> [*] : stock empty (a winner)
```

`draw` and `done` are transient. Only `play` waits for a player: the one on turn (`playCard`, `discard`, `endTurn`, `askUndo`), the one who has just discarded (`askUndo`), and anyone asked to approve an undo (`answerUndo`).

The host's options are `stockSize` (how many cards each stock pile is dealt, 1 to 100, if the deck has enough for everyone), `handSize` (what a hand is filled to, 1 to 10), `discardPiles` (how many each player has, 1 to 6), `stepCards` (whether special cards besides the +1 are in play) and `deck`, how many there are of each card, as a flat `{ KEY: count }` of at most 1000 cards. The numbers and the +1 (`PLUS_1`) are always listed, though a count can be 0. Other special cards are optional, and the host can list any of them: the key is an operation and an amount from 1 to 99, such as `PLUS_2`, `MINUS_1`, `TIMES_3`, `DIVIDE_2`, `PLUS_OR_MINUS_2` or `TIMES_OR_DIVIDE_2`. Decks saved in an older form count `WILD` instead of `PLUS_1`, and are read as having that many +1s (`replaceWilds` in `specialCards.js`).

A special card goes on any build pile, but ×, ÷ and ×÷ not on an empty one, and moves its value round modulo 12, where 12 and 0 are the same place:

- landing on a multiple of 12 (+2 on 10, ×3 on 8) completes the pile, and the card is shuffled back with the rest;
- going past one (+2 on 11, ×2 on 7) completes the pile too, and the card stays as the start of the next, at 1 and 2 here;
- going below 0 comes round from the top without completing anything: −1 on an empty pile makes 11;
- landing on 0 (−1 on 1) empties the pile.

A ± is a + or a −, as its player chooses, so `playCard` says which for it: `operation: 'PLUS'` or `operation: 'MINUS'`. A ×÷ is a × or a ÷ in the same way: `operation: 'TIMES'` or `operation: 'DIVIDE'`. Without one of the two the play is refused, and `legalMoves` has a move for each of them on every pile the card fits. The command for any other card has no `operation`.

A **Swap** (`SWAP`, tagged `action`) is optional too. `playSwap` puts it on the shared `action` zone and opens the `swap` phase, where `finishSwap` names the hand cards to exchange. The replacements are drawn first, and then the old cards and the Swap are shuffled into the deck. With nothing to exchange, or nothing to draw, the Swap goes straight back. Since Swaps never run out, they don't count as progress when `finishTurn` looks for a blocked match: a round in which nobody built, and nothing but Swaps was drawn or left to draw, ends it.

**To add an operation,** add one entry at the end of `OPERATIONS` in `games/playskip/src/specialCards.js`: its symbol, whether it may go on an empty pile (`fitsEmptyPile`) and a `(value, amount) -> whole number` (`apply`) or, for a card like ± or ×÷, the operations its player chooses from (`choices`). The option check, the rules, the card definitions, the faces, the play previews and the deck editor all follow that table. The web client imports the same file as `@play/game-playskip/special-cards`, so it must stay free of imports.

The default counts, twelve +2s and six −1s, keep the average move at 1. A deck that can't be dealt is refused; an unbalanced one only gets a warning in the web client's deck editor.

### Taking a play back

A player can ask to take back their last play, or the discard that ended their turn (`askUndo`). Every other player gets an `answerUndo { cardId, approve }` move for each answer. Once all of them have approved, it is undone, and the one before it can be asked about next. One "no" and it stands, with everything before it. The request holds nothing up: when the player on turn plays on, discards or ends the turn, it is dropped, so a player who is away can't block the table.

Only plays that showed nobody a new card can go back: from the hand or a discard pile, and without a hand refill that drew a card. A play from the stock turns its next card over, so it stands, and so do the plays before it.

A discard can go back until the next player makes a move, and that player is then one of those asked. The turn is the asker's again, and what the next player drew goes back on top of the deck in its old order. Nobody else learns those cards, because a move from a hand to the deck hides its card from everyone but the hand's owner. If the next player's own move is taken back, the discard before it can be asked about again. A turn ended with an empty hand (`endTurn`) can't go back.

`undo.js` keeps all of this on `state.turn`: for each play or discard that can still go back, where the card came from, the turn as it was, and what lay on the build pile. An undo moves those cards back, out of the deck too if the play completed the pile, and leaves the rest of the deck in the order it is in. The view shows everyone the open request as `undoRequest: { playerId, card, buildPile, approvedBy, waitingFor }`, or null, with `discardPile` instead of `buildPile` for a discard. Naming the card gives nothing away, because it was played face up.

## PlayFlip

Push your luck: hit to flip a card or stay to bank the round's points. Flip a number you already hold and you bust. Seven different numbers end the round with a bonus. Action cards (Lock In, Triple Draw, Lifeline) change the odds. First to the target score wins.

Every card on the table is face up, so only the deck is hidden: `deck` (hidden), `discard` (public), `line:<id>` (public, perPlayer).

PlayFlip shows how far the phase machine can go. Card effects go onto a **task stack** and a `resolving` phase works through it in its `onEnter`:

```mermaid
stateDiagram-v2
    [*] --> turn
    turn --> resolving : hit (task pushed)
    turn --> nextTurn : stay
    resolving --> choosing : an action card needs a target<br/>(request opened)
    choosing --> resolving : chooseTarget
    resolving --> nextTurn : stack empty
    resolving --> roundOver : Lucky Seven, deck exhausted,<br/>or nobody still active
    nextTurn --> turn : onEnter passTurn
    nextTurn --> roundOver : nobody active
    roundOver --> turn : onEnter finishRound<br/>(deal next round)
    roundOver --> [*] : target score reached
```

`phaseOf` checks, in order: match over, then round over, then unresolved request (`choosing`), then tasks waiting (`resolving`), then turn done (`nextTurn`), and otherwise `turn`. Only `turn` (`hit`, `stay`) and `choosing` (`chooseTarget`) wait for a player.

## Climb (the example game)

`games/_example/src/climb.js` is about 300 lines and shows a complete game on core: a tiny race to empty your stock onto one shared build pile that climbs 1 to 6. It proves a game other than PlayDeal fits core without changing it, and it is what the server's tests play because its matches are short. The server hosts it only when `SHOW_EXAMPLE_GAMES=true`. **Read it first if you are writing a new game.**

## Adding a new game

```mermaid
flowchart LR
    A["1. games/NAME/<br/>package.json<br/>name @play/game-NAME<br/>exports ./src/index.js"] --> B["2. defineZones,<br/>defineActions,<br/>definePhases,<br/>defineGame"]
    B --> C["3. tests with<br/>@play/core/testing<br/>playRandomMoves"]
    C --> D["4. apps/server/package.json<br/>dependency +<br/>registeredGames.js entry"]
    D --> E["5. npm install<br/>(creates the symlink)"]
    E --> F["6. apps/web/src/games/<br/>registry.js entry +<br/>plugin folder (Table,<br/>RulesSheet, Thumbnail)"]
```

1. Create `games/<name>/package.json` with `"name": "@play/game-<name>"`, `"type": "module"`, `"exports": { ".": "./src/index.js" }` and a dependency on `@play/core`.
2. Write the definition. Declare zones first (visibility drives views and redaction), then the actions and phases, then `view`, `legalMoves` and `outcome`. Let `defineGame` catch mistakes at load time.
3. Test with seeded runtimes, and use `playRandomMoves` from `@play/core/testing` so every legal move is proved to dispatch.
4. Register it on the server: add the package to `apps/server/package.json` and the definition to `REGISTERED_GAMES` in `apps/server/src/games/registeredGames.js`. The first entry is the default game for new rooms.
5. Run `npm install` so npm links the new workspace.
6. Give it a table in the client: an entry in `apps/web/src/games/registry.js` (name, pitch, option labels, `load()`), and a plugin folder exporting `Table`, `RulesSheet` and `Thumbnail`. A game without a plugin is hosted but left out of the picker.

**Remember to bump `version`** whenever a rules change could make a stored command log replay differently. Active matches on the old version are abandoned at boot rather than replayed wrongly.
