# @play/core: the GameDefinition contract

A game is one `GameDefinition` object. `GameRuntime` (and later the server) drives a match through it and knows nothing else about the game. Source: `packages/core/src/runtime/`. Working examples: `games/playdeal/src/playDeal.js` (a full game), `games/_example/src/climb.js` (Climb, a small complete game that uses every building block below) and `packages/core/tests/runtime/raceGame.js` (about 100 lines, runtime only).

## The definition

```js
import { defineGame, defineActions, definePhases } from '@play/core';

export const myGame = defineGame({
  id: 'mygame',            // stable key; saves carry it
  name: 'MyGame',          // shown to players
  version: 1,              // rules version: a save only loads on the same version. Bump it when a rule change could make an old command log replay differently.
  minPlayers: 2, maxPlayers: 6,
  defaultOptions: { stockSize: 30 },     // EVERY option, with its default. Unknown keys are refused.
  validateOptions(options, { playerCount }) { return null /* or 'a problem, as a sentence' */ },  // optional; gets defaults merged with overrides
  setup({ players, options, rng }) { return state },    // builds the starting state
  actions: defineActions([...]),
  phases: definePhases({...}),
  view(state, playerId) { return plainData },            // what one player may see
  legalMoves(state, playerId) { return [move, ...] },    // every move the player may make now (see "Legal moves")
  legalActions(state, playerId) { return ['play', ...] },// optional; command types the player may send now. Default: the types of legalMoves
  outcome(state) { return null /* or { winners: [id], scores?: { [id]: n } } */ },
  redactEvents(events, playerId) { return events },      // optional; default shows every event
});
```

`defineGame` checks every field, refuses unknown fields (so a typo fails loudly), checks that every command type a phase allows has an action, and returns the definition frozen, with the optional functions filled in. A malformed game throws when its module loads.

### Rules every game must follow

- **Players** are positive whole numbers, the seat numbers the host picks (usually `1..n`). The `players` list is in turn order. Use these ids as your player ids, for example in zone ids such as `hand:2`.
- **State** is whatever object `setup` returns. Only the game's own functions touch it. Store the `rng` in it.
- **Determinism.** All randomness comes from `rng` (`rng.rand()`, `rng.randIntBetween(a, b)`, `zones.shuffle(zoneId, rng)`). Never use `Math.random`, `Date` or anything else that differs between runs. A save is only the seed plus the commands, and loading replays them.
- **The RNG keeps the deck secret.** `RandomNumberGen` is a keyed stream: block `n` is HMAC-SHA256(key = the seed's text, message = `n` as 8 big-endian bytes), read as eight 32-bit words; `rand()` takes 53 bits from two words, and `randIntBetween` uses rejection sampling so every value is equally likely. A player sees some of its output (their own cards show where the shuffle put them), so it must not be invertible: the old xmur3 + mulberry32 generator had 32 bits of state and a player could rebuild every hand from their own in minutes. The server's seed is 128 bits from `crypto.randomBytes` and never leaves the server (it is in neither views, events, room summaries nor anything else sent to a client). Changing the stream changes every deal, so it means bumping every game's `version`; this was done (version 2) when HMAC replaced mulberry32, and older saves are refused.
- **`view`** returns fresh plain JSON that shares nothing with the state. Hidden card ids must never appear: ids are handed out in deck order, so an id gives its card away.
- **`validateOptions(options, { playerCount })`** gets the defaults merged with the overrides. `playerCount` is given when the match starts (`GameRuntime.create` always passes it) but is missing when a host checks options before the players are known (a lobby), so check anything that depends on it only when it is there. PlayCount uses it to refuse a stock size the deck can't deal.
- **`legalMoves`** must only offer moves dispatch accepts as they stand (see "Legal moves"). An open request or choice must be shown in full to whoever must answer it: kind, who asked, the amount or options, and the command types that answer it (PlayDeal's `requests[].allowedResponses`, PlayFlip's `choice.allowedResponses`). Only that player's view lists the answers: a "No" among them shows they hold one.
- **`outcome`** is `null` while the match is on. Once it returns non-null, the runtime refuses every command with `GAME_OVER`.
- **`setup`** emits nothing visible: clients read the starting view. Any events it creates are dropped.

## Actions: `defineActions([{ type, guards, apply }])`

- `type`: the command type (`command.type`). Each type appears once.
- `guards`: `(state, command) => null | error(code, message, details?)`. They run in order and stop at the first error, so a later guard can rely on an earlier one. Guards only read the state. Use `CoreErrors` codes, or spread them into your own list: `{ ...CoreErrors, MY_CODE: 'MY_CODE' }`.
- `apply(state, command, events)`: changes the state and emits events, `events.emit('type', { ...fields })`. It runs only after every guard passes, so it may assume what they checked. It must not throw for player input. A refusal belongs in a guard.
- A command is plain JSON from a client: `{ type, playerId, ...fields }`. Treat every field as untrusted until a guard has checked it.

## Legal moves: `legalMoves(state, playerId)`

Every move the player may make now, for a client that works by "select a card, then tap where it goes" (UI decision G1 option B). Only legal things glow, so normal play never meets a refusal. A move is plain JSON:

```js
{
  command: { type: 'playAction', playerId: 1, cardId: 41, collectionId: 3, targetPlayerId: 2 }, // dispatch accepts it as it stands
  label: 'Play',                      // optional: a short verb for a button or chip
  source: { zoneId: 'hand:1', cardId: 41 },             // optional: what the player selects first
  targets: [{ zoneId: 'collection:3' }, { playerId: 2 }], // what they tap after it, in order; [] when nothing
  requestId: 7,                       // optional: the open request (response window) the move answers
  picks: [{ field: 'augmentCardIds', kind: 'cards', options: [52, 53], min: 0, max: 2 }], // optional
}
```

- **`command`** is complete, `playerId` included. The client sends it unchanged, or with a pick's field filled in differently (below). The server's guards stay the source of truth.
- **Spots** (`source` and each target) say where on the table something is, with whichever of these apply: `zoneId` (a core zone, e.g. `bank:1`, `build:3`, `line:2`), `cardId` (a card in it), `playerId` (a seat), `area` (a client-drawn place that is no zone: `play` for the centre where an action card aimed at nobody or everyone is played, `newCollection` for a new collection of the player's own). A move without `source` is a button (Draw, End turn, Hit, Accept).
- **Grouping.** The client groups moves by `source` to find what is selectable, then by `targets[0]` for where the selected card can go, then by `targets[1]` and so on: a move with two targets (PlayDeal's Swap: their card, then yours; rent aimed at one player: your collection, then the player) is two taps. A move with a `source` and no targets acts on the selected card itself (PlayDeal's Flip, a "No"): the client shows it as a chip on the selection. When one place takes more than one move, the client shows verb chips from `label`. UI decision C2 (table for one pick, sheet for more) maps onto `targets.length`.
- **Picks** are for a command field whose choices multiply too fast to list each one: which cards pay a debt, which cards to discard, which Rent Hikes to add. `command` already holds one accepted choice, the game's suggestion (C2: pre-select payment cards), and the pick describes the others: `{ field, kind: 'cards', options: cardIds, min, max, ...rules }` means `command[field]` may be any `min`..`max` of `options` that also meets the rules. PlayDeal's payment adds `minValue`: the picked cards' values must total at least `minValue`, or be every option when those total less, and no picked card may be spare (the others already covering `minValue`). A game documents any rule it adds.
- **What is left out.** A move that is legal but does nothing (PlayDeal: moving a card that is alone in its collection out to a new one) may be left out. Everything offered must be accepted.
- **`legalActions`** is optional. The default is the types of `legalMoves`, in order, each once. PlayDeal keeps its own (a per-phase hint that its tests pin down); the other games use the default.
- **`makeMove({ command, label?, source?, targets?, requestId?, picks? })`** builds a move, leaving out the optional fields not given so the move stays plain JSON.

How the games fill it in:
- **Climb / PlayCount:** each playable card (hand, the top of the stock, the top of each discard pile) onto each build pile it fits (`targets: [{ zoneId: 'build:2' }]`); each hand card onto each of the player's discard piles; `endTurn` only with an empty hand.
- **PlayFlip:** Hit and Stay buttons for the turn player; a choice gives one `chooseTarget` move per option, `source` the action card, `targets: [{ playerId, zoneId: 'line:<id>' }]`, `requestId` the choice.
- **PlayDeal:** `drawCards`; bank (`bank:<id>`); play a property (each collection it fits, `newCollection`); move a property; flip a wild (no target); play an action card through its ability's `moveOptions` (the centre, an opponent, a collection to charge rent on, a card or set to take); add a building; `endTurn`; `discard` (a pick of 1..over-the-limit hand cards); and in the responses phase `sayNo` (one per "No" card held), `pay` (a suggested payment plus a `minValue` pick) or `giveIn`, and `placeProperty` for each paid or stolen card waiting in `pending:<requestId>`.

**Testing.** `@play/core/testing` holds the checks every game runs: `findBadMoves(runtime, playerIds)` (moves that are malformed or that `runtime.check` refuses), `findMovesThatFailToDispatch(definition, runtime, playerIds)` (each move really dispatched on a replayed copy) and `playRandomMoves(definition, { players, seed, options }, { maxCommands, replayEvery })`, which plays a seeded match by random legal moves, checking every player's moves before each command, and throws when a move fails or nobody can move while the match is on. It returns `{ runtime, commands, isOver, typeCounts }`, so a test can also check the matches reached every command type.

## Phases: `definePhases({ phaseOf, turnOf?, phases })`

Phases are **derived, not stored**. `phaseOf(state)` works out the current phase name from facts in the state (or returns `null` outside the phased part of the game). `turnOf(state)` returns whose turn it is, or `null`. The game's **position** is `{ playerId: turnOf, phase: phaseOf }`.

```js
phases: [
  { name: 'draw',    allowedActions: ['draw'] },
  { name: 'play',    allowedActions: ['playCard', 'discard'] },
  { name: 'done',    allowedActions: [], onEnter(state, events) { /* start the next player's turn */ } },
]
```

After every accepted command the runtime calls `settle`:

1. While the position has moved (a new phase, or a new player's turn in the same phase) and the phase it moved into has an `onEnter`, run that `onEnter`. Typical uses are **transient phases** whose `onEnter` changes the facts so the game moves on: `done` starts the next turn, `roundOver` scores and deals the next round. Entering a phase without `onEnter` stops the chain. More than 100 entries in one settle throws (the phases are moving each other on in a loop).
2. If the final position differs from the position before the command, emit one `phaseChanged { playerId, phase }` (`CoreEvent.PHASE_CHANGED`). Positions passed through on the way are not reported.

`settle` also runs once after `setup`, with its events dropped, so an initial `onEnter` (such as dealing the first hand) runs.

`allowedActions` feeds `legalActions` (`phases.allowedActions(state)` returns the current list) and **`phases.guard`**, a ready-made guard that refuses with `WRONG_PHASE`. The runtime does **not** enforce phases on its own. Put `phases.guard` in each action's guard list where you want the phase check, because guard order decides which error a player sees first (for example, `isTurnOwner` before the phase check gives "not your turn"). `allowedActions` is the only place that says which commands a phase takes, so don't write per-action phase checks as well. The refusal names where the command is allowed: "drawCards is sent in the draw phase, not in the action phase".

How the three games fit:
- **PlayDeal:** `draw → action ⇄ responses → discard → done`. `done.onEnter` starts the next turn.
- **PlayCount:** `draw → play → done`. `draw.onEnter` fills the hand to 5 (no command needed). `discard` (allowed in `play`) sets the fact that ends the turn, and `done.onEnter` passes the turn on. Zones: a `topCard` stock pile per player, four public discard piles per player (`count: 4`) and four shared build piles. Climb (`games/_example`) is a small version of this shape.
- **PlayFlip:** the round and match layer is transient phases. `turn` (hit or stay for `turnOf`), then `roundOver.onEnter` (score, check 200, next dealer, deal) moves back into `turn`, or the match ends because `outcome` becomes non-null. Use `onEnter` on `turn` to skip players who have stayed or busted. Freeze, Flip Three and giving away a second Second Chance each open a request on the drawer (`targetId` = the drawer, not contestable). A `choosing` phase derived from `requests.hasUnresolved()` holds the turn until they answer with a choose-target command.

## GameRuntime

```js
const match = GameRuntime.create(myGame, { players: [1, 2, 3], options: { stockSize: 20 }, seed: 'abc' });
match.dispatch({ type: 'draw', playerId: 1 });  // { ok: true, events } | { ok: false, error: { code, message, details? } }
match.view(2); match.legalMoves(2); match.legalActions(2); match.outcome();
match.check({ type: 'draw', playerId: 2 });  // null when dispatch would accept it, else the error; changes nothing
const saved = match.save();   // { gameId, version, options, seed, players, commands }, plain JSON
const again = GameRuntime.load(myGame, saved);  // replays; throws on another gameId/version or a refused command
```

- `create` throws (it doesn't return an error) when the player count, player ids, options or seed are wrong. The host validates them first (with `definition.minPlayers`, `maxPlayers` and `validateOptions`, passing `{ playerCount }` once it is known). `seed` is a string or a finite number, saved as given. A number is keyed as its decimal text, so `42` and `'42'` give the same match. When the seed is missing, a random one is used and saved.
- `dispatch` order: the command is not an object → `BAD_COMMAND`; `outcome` is non-null → `GAME_OVER`; no action handles it → `UNKNOWN_ACTION`; then the action's guards. A refused command changes nothing and is not logged. If it's accepted: `apply`, then `settle`, then a JSON copy of the command is appended to the log.
- Events are **unredacted**. Send each player `definition.redactEvents(result.events, playerId)`.
- `save()` reveals every hidden card when replayed. Never send it to a client.
- `getStateForTests()` returns the live state for test setup. Changing it skips every rule.
- `runCommand(definition, state, command)` is the same pipeline without the log, for harnesses that hold their own state (PlayDeal's `PlayDealGame` uses it with its lobby commands).
- `checkCommand(definition, state, command)` is `check` for such harnesses: the refusal `runCommand` would give, or null, without running anything (guards only read the state).

## Cards: `Card`, `CardStore`

```js
const store = new CardStore(definitions, deckList, createCard?);  // definitions { KEY: {...} }, deckList { KEY: count }
store.get(id) /* Card | null */; store.all(); store.ids(); store.definitionsInPlay();  // { KEY: copy } for the client
```

- A **definition** is whatever the game needs (`{ number: 7 }`, `{ type: 'property', sets: [...] }`) plus an optional `tags` list. Copies share it.
- A **`Card`** is `{ id, key, definition, state }` with `hasTag(tag)`. `id` is a whole number from 1, handed out in deck-list order. `key` is the definition's key. `state` is a plain-JSON bag for what changes in play (PlayDeal: `activeSet`; Climb: a wild's `playedAs`).
- **`createCard(id, key, definition)`** lets the game return a `Card` subclass with accessors and a starting state (PlayDeal's `state/Card.js`: `activeSet`, `value()`, `sets()`). Without it, cards are plain `Card`s.
- **`viewCard(card)`** is `{ id, key, ...copy of state }`. Only for cards the viewer may see.

## Zones: `defineZones` and `ZoneStore`

A game declares its **zone layout** once. Views and event redaction are built from it, so who sees what is stated in one place.

```js
const layout = defineZones({
  deck:    { visibility: 'hidden' },                         // one shared zone: 'deck'
  build:   { visibility: 'public', count: 4 },               // 'build:1' .. 'build:4'
  hand:    { visibility: 'owner',   perPlayer: true },       // 'hand:<playerId>'
  stock:   { visibility: 'topCard', perPlayer: true },       // 'stock:<playerId>'
  discard: { visibility: 'public',  perPlayer: true, count: 4 }, // 'discard:<playerId>:1' ..
  collection: { visibility: 'public', dynamic: true },       // the game adds and removes these itself
});
layout.addSharedZones(zones);            // in setup
layout.addPlayerZones(zones, playerId);  // as each player is seated
layout.playerZoneIds('discard', 2);      // ['discard:2:1', ..., 'discard:2:4']
```

- A zone's **kind** is its id up to the first `:`, and every zone of a kind has the kind's visibility. An undeclared kind throws.
- **Visibility:** `public` (everyone sees every card), `owner` (`perPlayer` kinds only: the owner sees the cards, others the count), `hidden` (count only), `topCard` (the top card and the count, as for a stock pile with its top card face up).
- `layout.viewZone(table, zoneId, viewerId)` returns `{ count, cards }` when the viewer sees every card, `{ count, top }` for a `topCard` zone, else `{ count }`. `table` is `{ zones, cards }`, usually the state. `layout.viewFor(table, viewerId)` returns every zone that way, `{ zoneId: zoneView }`. A game's `view` is that (or its own shape built from `viewZone`, as PlayDeal does) plus extras such as whose turn it is.
- **`layout.redactEvents`** is a ready `redactEvents` for the definition. A `cardMoved` between two places the viewer can't see loses its `cardId`. A card leaving a `topCard` zone counts as seen (it was the visible top), and one arriving there doesn't (a stock pile is dealt face down). Move only the top card out of a `topCard` zone. Any other event about a card that may be hidden must name the card's zone as `zoneId` (for example PlayDeal's `wildFlipped`, `zoneId: state.zones.whereIs(cardId)`): viewers who can't see that zone don't get the event at all, since even a redacted copy would say what kind of card is there. Other events pass through unchanged, so an event without `zoneId` must not name a hidden card.
- `ZoneStore` holds the cards: `addZone`, `removeZone` (empty only), `hasZone`, `zoneIds()`, `zoneIdsOfKind(kind)`, `cardsIn`, `count`, `topCard`, `whereIs`, `move(cardId, toZoneId, events)` (emits `cardMoved`), `shuffle(zoneId, rng)`.

## Response windows: `Request`, `RequestStore`, `requestGuards`

When the match must wait for a player's answer, the game opens a **request**. Examples: a rent card opens one per opponent, and a card that makes its drawer pick a victim opens one on the drawer.

```js
state.requests = new RequestStore(createRequest?);  // createRequest(fields) -> Request subclass (PlayDeal adds sourceCardId)
const request = state.requests.create({ kind: 'freeze', authorId: 3, targetId: 3, payload: {}, contestable: false });
request.whoMustRespond();   // targetId first; each contest passes it to the other side; null once not open
request.contest(playerId);  // a counter card (PlayDeal's "No"); only when contestable
request.accept();           // whoever must respond accepts: even contests -> AGREED, odd -> CANCELLED
request.close();            // after the game has carried out an AGREED request
request.expire();           // ends an OPEN request unanswered (EXPIRED)
state.requests.hasUnresolved();   // any OPEN or AGREED: derive a "responses" phase from this
state.requests.awaiting(playerId); // the open requests waiting on this player
```

- `RequestStatus`: `open`, `agreed`, `cancelled`, `closed`, `expired`.
- `requestGuards(state => state.requests)` returns `{ requestExists, requestIsOpen, isWhoMustRespond, requestIsContestable }` for commands carrying `requestId`. List them in that order. They refuse with `BAD_TARGET`, `REQUEST_NOT_OPEN`, `NOT_YOUR_RESPONSE` and `NOT_CONTESTABLE`.
- Which command types answer a request (pay, give in, choose a target) is the game's own rule, in its guards and `legalActions`. The request records who must answer and how it stands.
- The game emits its own events about requests (PlayDeal's `requestOpened` and `requestChanged`).

## Other core building blocks

`error / succeed / fail`, `runGuards`, `EventLog`, `CoreErrors`, `CoreEvent` (`cardMoved`, `phaseChanged`), `PlayerStore` (`add(id?)`, `ids()` in seat order), `buildCards / combineDecks`, `RandomNumberGen` (`new RandomNumberGen(seed)` with a string or finite number seed, `rand()`, `randIntBetween(min, max)`, `getSeed()`; the runtime makes it, so games only use the one `setup` receives).

## How to add a game

1. Create `games/<name>/` with `package.json` (`"name": "@play/game-<name>"`, `"type": "module"`, `"exports": { ".": "./src/index.js" }`, a dependency on `"@play/core": "*"`, and mocha with chai as for PlayDeal). Run `npm install` at the root.
2. Declare the cards (definitions, a deck list, and a `createCard` factory if cards carry state) and the zone layout with `defineZones`.
3. Write the state: a class or a plain object built in `setup`. It holds `rng`, `cards` (a `CardStore`), `zones` (a `ZoneStore` filled by `addSharedZones` and `addPlayerZones`) and the players in the order given. If any player must answer anything, it also holds `requests` (a `RequestStore`).
4. Write one file per action (`{ type, guards, apply }`) and list them with `defineActions`.
5. Declare the phases with `definePhases`. Derive the phase from facts. Use transient phases with `onEnter` for automatic steps.
6. Write `view` (`layout.viewFor(state, playerId)`, or `layout.viewZone` for each zone, plus your extras, and any open request in full for whoever must answer it), `legalMoves` (built with `makeMove`) and `outcome`, and set `redactEvents: layout.redactEvents`.
7. Export the game from `src/index.js` as `export const myGame = defineGame({...})`.
8. Test through `GameRuntime`. Cover each rule, a save → `JSON` → load round trip that compares every player's view and the save, a scenario from a fixed seed, and `playRandomMoves` from `@play/core/testing` over a few seeds and table sizes. Put each test's setup on the state from `getStateForTests()`.
9. Register it with the server's `GameRegistry` (Phase 2C), which is one line.
