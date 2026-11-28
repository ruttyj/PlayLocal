# PlayDeal engine architecture: build plan

How the agreed design in [decisions.md](decisions.md) gets built. Proposal IDs (A1, D2...) refer to
[proposals.html](proposals.html): read the proposal for the design, mockup and code sample, and
decisions.md for the answers to its open questions. This file adds only what the page doesn't: who
builds what, in what order, and the shared interfaces that let pieces be built independently.

Status: **built** (2026-11-28). All nine pieces landed; `npm test` in `server/PlayDeal` passes 303 tests. Nothing committed yet.

## Ground rules for every piece

- Load the `coding-standards` skill before writing code. Its rules win over the old code's style.
- Plain Node (v20), CommonJS (`require` / `module.exports`), no new runtime dependencies.
- All paths below are under `server/PlayDeal/`.
- Tests use mocha + chai `assert`, are named `*.test.js`, and live under `tests/` in the folder for their
  area (`tests/cards/`, `tests/state/`, `tests/rules/`, `tests/actions/`, `tests/scenarios/`, `tests/views/`).
  Run them with `npm test` from `server/PlayDeal`. A piece is done only when the **whole** suite passes.
- Don't touch `src/legacy/` or `tests/legacy/` (the old engine and its tests) unless the piece says so.
- Don't commit. The orchestrator reviews the working tree and the user decides about commits.
- Player ids are numbers starting at 1, given out in join order. Card ids are numbers starting at 1,
  given out in deck-list order. Collection and request ids are numbers starting at 1.

## Shared interfaces

Pieces that run in parallel must stick to these. A piece may **add** to an interface (new methods,
error codes, event types); it must not rename or change what's listed here.

### `src/protocol/` (plain constants, no `require`)
- `errors.js` exports `Errors`: the codes in B1, plus `GAME_NOT_STARTED`, `GAME_ALREADY_STARTED`,
  `NOT_ENOUGH_PLAYERS`, `GAME_OVER`, `BAD_TARGET`, `COLLECTION_NOT_YOURS`, `CARD_DOESNT_FIT`,
  `REQUEST_NOT_OPEN`, `NOT_CONTESTABLE`. Value = key.
- `commands.js` exports `Command`: `JOIN_GAME: 'joinGame'`, `START_GAME`, `DRAW_CARDS`, `BANK_CARD`,
  `PLAY_PROPERTY`, `MOVE_PROPERTY`, `FLIP_WILD`, `PLAY_ACTION`, `ADD_BUILDING`, `SAY_NO`, `GIVE_IN`,
  `PAY`, `PLACE_PROPERTY`, `DISCARD`, `END_TURN` (camelCase values).
- `events.js` exports `Event`: at least `CARD_MOVED: 'cardMoved'`, `PLAYER_JOINED`, `GAME_STARTED`,
  `TURN_STARTED`, `PHASE_CHANGED`, `ACTION_USED`, `REQUEST_OPENED`, `REQUEST_CHANGED`, `GAME_WON`.

### `src/rules/`
- `result.js`: `error(code, message, details?)`, `succeed(events)`, `fail(problem)` (B1).
- `EventLog.js`: class with `emit(type, data)` and `flush()` (E1 code sample).

### `src/state/`
- `ZoneStore.js`: as A3, plus `hasZone(zoneId)`, `removeZone(zoneId)` (throws unless empty),
  `zoneIdsOfKind(kind)` (e.g. `'collection'` → `['collection:1', ...]`) and `count(zoneId)`.
  `move` throws on a missing zone. The last card in a zone is its top.
- `Card.js`: class with `id`, `key`, `definition`, `activeSet` (wild and normal property cards start on
  `definition.sets[0]`; `null` for other cards), `hasTag(tag)`, `value()` (definition value, 0 if none),
  `sets()` (definition sets or `[]`).
- `CardStore.js`: `new CardStore(definitions, deckList)` builds `Card`s with `buildCards`; `get(id)`,
  `all()`, `ids()`.
- `PlayerStore.js`: `add()` → new id, `ids()` in join order, `has(id)`, `count()`.
- `CollectionStore.js`: `create(ownerId)` → new id, `ownerOf(id)`, `idsOf(ownerId)`, `remove(id)`,
  `has(id)`. Creating or removing the matching `collection:<id>` zone is the caller's job.
- `RequestStore.js`: piece 3 writes a minimal version (`hasUnresolved()` returns `false`); piece 6 owns it
  after that.
- `GameState.js`: as A2. `settings` defaults to A2's `DEFAULT_SETTINGS`. `turn` is `null` before the
  game starts, then `{ playerId, hasDrawn, actionsUsed, wantsToEnd }`. `status` is
  `{ stage: 'lobby' | 'playing' | 'finished', winnerId }`.

### `src/cards/`
- `definitions.js` exports `CARD_DEFINITIONS`, keyed by card key: `{ type, name?, value, tags, sets?, ability?, building? }`
  as C1. Every card from today's `CardFactory`, `CardManager` and wild-card data, with display names
  carried over from `templates/default.js`. Tags use today's `Card.TAG_*` string values, except
  `ambigious` is spelled `ambiguous`.
- `propertySets.js` exports `PROPERTY_SETS` (`{ code: { colorCode, tags, rent: { cardCount: value } } }`) and
  `getSetSize(code)`, counted from the definitions' non-wild property cards.
- `decks.js` exports `DECKS`: `cash`, `properties`, `wildProperties`, `actions`, `standard` (all four
  combined), and the old scenario names `cashOnly`, `propertyOnly`, `propertyCash`, `propertyPlusWild`,
  `propertyWildCashAction`, with the same contents the old `CardManager.setup` produced.
- `buildCards.js` exports `buildCards` and `combineDecks` (C1 code sample).

### `src/PlayDealGame.js` (piece 4)
- `new PlayDealGame({ seed, deckList = DECKS.standard, settings, dealOnStart = true })`.
- `dispatch(command)` (A1, with B1 results and E1 `phaseChanged` detection). Commands are refused with
  `GAME_OVER` once the game is finished.
- Test-only: `getStateForTests()`, `findCardForTests(zoneId, key)` (first matching card id or `null`).
- `getView(playerId)`, `save()` and `static load(saved)` arrive in piece 7.

## Pieces

| # | Piece | Proposals | Depends on | Runs alongside | Effort |
|---|---|---|---|---|---|
| 1 | Tooling and moving the old engine aside | F1 | none | none | medium |
| 2 | Card definitions, decks, CardStore | C1 | 1 | 3 | medium |
| 3 | Protocol, results, events, zones, stores, GameState | A2, A3, B1, E1 | 1 | 2 | medium |
| 4 | Dispatch, guards, phases, turn actions, test helpers | A1, B2, D1, F2 | 2, 3 | none | high |
| 5 | Collections: play, move, flip, win check | A3, A1 | 4 | none | medium |
| 6 | Requests, "No" chain, payments, playAction with collectValue and chargeRent | D2, D3, C2 | 5 | none | high |
| 7 | Views, redaction, save and load | E2, E3 | 6 | 8 | medium |
| 8 | Remaining abilities and buildings | C2 | 6 | 7 | medium |
| 9 | Port the old tests (Z1 included), delete legacy, update docs | Z1, F1 | 7, 8 | none | medium |

### 1. Tooling and moving the old engine aside (F1)
- Move `tests/package.json` up to `server/PlayDeal/package.json` (name `playdeal-engine`, private), with
  `"test": "mocha \"tests/**/*.test.js\""` and pinned chai 4 / mocha 10 versions. Delete
  `tests/package.json` and `tests/package-lock.json`, run `npm install` at `server/PlayDeal`, and make
  sure `node_modules` is gitignored there.
- Move the old engine to `src/legacy/` (keeping its sub-folders) and its tests to `tests/legacy/`,
  renamed to `*.test.js`. Fix the `require` paths so the old suite passes as before. Leave
  `src/utils/RandomNumberGen.js` where it is (the new engine uses it too), and point legacy at it.
- Remove the debug `console.log`s in legacy `_cleanUpCollection` so the test output is readable.
- Fix the README's test instructions (path and commands).
- Done when `npm test` at `server/PlayDeal` runs the legacy suite, passes, and exits non-zero if a test
  fails (check by temporarily breaking one assertion, then undo).

### 2. Card definitions, decks, CardStore (C1)
- Owns `src/cards/**`, `src/state/Card.js`, `src/state/CardStore.js`, `tests/cards/**`.
- Tests: every key in every deck has a definition; deck sizes match the old scenarios; `buildCards` id
  order and unknown-key error; `getSetSize` matches the old property set sizes; wild cards start on their
  first set.

### 3. Protocol, results, events, zones, stores, GameState (A2, A3, B1, E1)
- Owns `src/protocol/**`, `src/rules/result.js`, `src/rules/EventLog.js`, `src/state/**` except
  `Card.js` and `CardStore.js`, and `tests/state/**`, `tests/rules/result.test.js`.
- `GameState` requires `../cards/definitions` and `./CardStore` (piece 2, same interfaces as above). If
  piece 2 hasn't landed when testing, test `GameState` last.
- Tests: ZoneStore moves, errors, `removeZone`, `zoneIdsOfKind`; stores; GameState defaults and
  settings override.

### 4. Dispatch, guards, phases, turn actions, test helpers (A1, B2, D1, F2)
- Owns `src/PlayDealGame.js` (new), `src/actions/**` (with `index.js` as the registry),
  `src/rules/guards.js`, `src/rules/phases.js`, `src/rules/turns.js` (dealing, drawing, starting the
  next turn, using an action), `tests/helpers/**`, `tests/actions/**`, `tests/rules/guards.test.js`,
  `tests/rules/phases.test.js`.
- Commands: `joinGame` (lobby only; emits `playerJoined` with the new id), `startGame` (needs
  `minPlayers`; shuffles with the seeded RNG unless the deck was built for a test; deals
  `startingHandSize` when `dealOnStart`), `drawCards` (draws 2, or 5 with an empty hand; recycles the
  active and discard piles into the deck when it runs out), `bankCard`, `discard`, `endTurn`.
- `dispatch` starts the next player's turn when the phase reaches done (A1 decision).
- Test helpers (F2): `buildTestGame(layout)`, `expectOk`, `expectError`. `layout.collections` maps a
  player id to arrays of card-key arrays, one per collection. Cards not placed stay in the deck in
  list order, unshuffled.
- Port the turn and bank scenarios from `tests/legacy/2_GameTest.test.js` ("Game Start", "Turn and
  Phase", "Bank") to `tests/actions/`.

### 5. Collections: play, move, flip, win check (A3, A1)
- Owns `src/rules/collections.js`, `src/actions/playProperty.js`, `moveProperty.js`, `flipWild.js`,
  their registration in `src/actions/index.js`, and `tests/actions/` and `tests/rules/` files for them.
- A collection's set is worked out from its cards (A3 decision): the `activeSet` of its first card with a
  definite set, else ambiguous. A card fits a collection if it's a super wild, or the collection is empty
  or ambiguous, or the card's active set matches. `playProperty` with no `collectionId` makes a new
  collection; `moveProperty` and `flipWild` are free actions. Empty collections are removed.
- After any change to collections, check for a win (`setsToWin` complete sets of different codes): set
  the stage to finished and emit `gameWon`.
- Port "Plain Collections" and "Collections with wildcards" from the legacy game test.

### 6. Requests, "No" chain, payments, playAction (D2, D3, C2)
- Owns `src/state/Request.js`, `src/state/RequestStore.js`, `src/rules/payment.js`,
  `src/rules/requests.js`, `src/abilities/**` (`index.js` registry, `collectValue.js`, `chargeRent.js`),
  `src/actions/playAction.js`, `sayNo.js`, `giveIn.js`, `pay.js`, `placeProperty.js`, their registration,
  and their tests.
- One request per target, sharing `sourceCardId`. `whoMustRespond`, `sayNo`, `giveIn` as D2. `pay`
  counts as the target giving in. `checkPayment` as D3. Bank cards go straight to the author's bank;
  property cards go to `pending:<requestId>` and the author places them with `placeProperty` (to a new
  or an existing collection). The request closes when nothing is left to place. "No" cards don't use an
  action. The phase is responses while any request is unresolved (open, or agreed with cards pending).
- `chargeRent` works out the rent from the collection (D3 and the old `calculateRent`). Double the Rent
  is played with the rent card through `augmentCardIds` and uses an action of its own (C2 decision).
- Port `tests/legacy/3_RequestTest.test.js` and Z1 to `tests/scenarios/`.

### 7. Views, redaction, save and load (E2, E3)
- Owns `src/views/**`, `getView`, `save` and `load` in `src/PlayDealGame.js` (only those methods and the
  command log), and `tests/views/**`, `tests/scenarios/saveLoad.test.js`.
- `getView(playerId)`: the viewer's hand, a count for other hands and the deck, every bank, collection,
  pile and pending zone, requests, turn with its current phase, status, and the card definitions. Add
  `redactEvents(events, viewerId)` using E2's `redactCardMoved`.
- `save()` / `load(saved)` as E3, with `SAVE_VERSION = 1`. Test that `load(save(game)).getView(id)`
  deep-equals `game.getView(id)` after several scenario games.

### 8. Remaining abilities and buildings (C2)
- Owns `src/abilities/` files other than `collectValue.js` and `chargeRent.js` (add them to the
  abilities registry), `src/actions/addBuilding.js` and its registration, and their tests.
- `drawExtra` (DRAW_CARDS: draw 2), and `stealProperty`, `swapProperty`, `stealCollection` (open
  requests, and do their effect when the request is agreed, using piece 6's request rules).
  `addBuilding` for houses and hotels, with the set-augment rules from the old card data. Houses and
  hotels from a broken set go to the owner's bank (D3 decision).

### 9. Port the old tests, delete legacy, update docs (Z1, F1)
- Check every scenario in `tests/legacy/` has a counterpart in the new tests, and port any that don't.
- Delete `src/legacy/`, `tests/legacy/` and anything else the old engine alone used.
- Update the root README's progress section and test instructions, and this plan's status.

## Not in this build

- Anything in E1 or F2 beyond the minimal form described in decisions.md (both still undecided).
- A server layer (rooms, sockets) and the client.

## Progress

- [x] 1. Tooling and moving the old engine aside: chai 4.5.0, mocha 10.8.2; the tracked `tests/node_modules` was removed from git.
- [x] 2. Card definitions, decks, CardStore: DEAL_BREAKER is now actually created (the old code silently made none).
- [x] 3. Protocol, results, events, zones, stores, GameState: added `Stage`, `ZoneStore.topCard`; GameState fills the deck.
- [x] 4. Dispatch, guards, phases, turn actions, test helpers: setup options `shuffle` and `dealOnStart`.
- [x] 5. Collections: play, move, flip, win check.
- [x] 6. Requests, "No" chain, payments, playAction with collectValue and chargeRent.
- [x] 7. Views, redaction, save and load.
- [x] 8. Remaining abilities and buildings.
- [x] 9. Old tests ported (51 of 54 already covered, 3 ported), save/load replay covers every command and a win, legacy deleted, README updated.
