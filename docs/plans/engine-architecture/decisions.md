# PlayDeal engine architecture decisions

The decision record for the target shape of the game engine in `server/PlayDeal/src` (commands, state,
cards, turns and requests, multiplayer readiness). The mockups and full code samples are in
[proposals.html](proposals.html), and the IDs below (A1, B1...) refer to it. This file is updated as
decisions are made.

Last updated: 2026-11-28 (decisions round 1)

## Proposal status

| ID | Proposal | Decision |
|---|---|---|
| A1 | Command dispatch: one entry point, one file per action | Yes |
| A2 | GameState: data only, no game back-references | Yes |
| A3 | Zones: every card in exactly one named place | Yes |
| B1 | One result shape with error codes | Yes |
| B2 | Guards: small reusable checks listed per action | Yes |
| C1 | Card definitions as data, decks as lists | Yes |
| C2 | Abilities: one module per action-card effect | Yes |
| D1 | Phase worked out from facts, not stored | Yes |
| D2 | Requests on the game, with a "No" chain | Yes |
| D3 | Payments: one rule, a pending zone, author places properties | Yes |
| E1 | Events out of every command | Undecided (minimal form built, see below) |
| E2 | Per-player views and redacted events | Yes |
| E3 | Save and load by replaying commands | Yes |
| F1 | Folder layout and a test script that can fail | Yes |
| F2 | buildTestGame: describe the table, not the setup steps | Undecided (built as a test helper, see below) |
| Z1 | Triple-No birthday test in the new shape | Yes |

## Decided conventions

### General
- Every proposal marked Yes takes the answers drafted on the proposals page (rev 1) to its open questions. Each answer is listed under "Open questions" below, ticked.

### Undecided proposals that accepted ones depend on (decided 2026-11-28 while planning the build)
- **E1:** `dispatch` returns `{ ok, events }` (A1, accepted), and redaction (E2, accepted) filters events, so a minimal `EventLog` and event constants are built. Which events to emit and how detailed they are is left open: each piece emits what its tests and views need.
- **F2:** Z1 (accepted) is written with `buildTestGame`, `expectOk` and `expectError`, so these are built as test-only helpers in `tests/helpers/`. Whether game tests should assert through views (F2's open question) is left open.

### Build approach (decided 2026-11-28)
- The new engine is built alongside the old one, not by wrapping it. The old code moves to `src/legacy/` (its tests keep running against it) and is deleted only once its test scenarios have been ported to the new engine. This replaces the "thin wrappers" in the page's build order step 3, because wrapping an API that is being replaced would be wasted work.

## Rejected

| What | Why |
|---|---|
| (none yet) | |

## Open questions

### Commands (A1, B1, B2)
- [x] Merge paired methods (play to new/existing collection, the two moves, the two flips) into single commands with optional fields? (A1; drafted: yes)
- [x] When a command finishes the turn, does the same dispatch start the next turn? (A1; drafted: yes)
- [x] Command type strings in camelCase or SCREAMING_SNAKE? (B1; drafted: camelCase)
- [x] Optional structured `details` on errors? (B1; drafted: yes, only where the UI needs it)
- [x] A guard list per action, or one validate function? (B2; drafted: guard list)

### State (A2, A3)
- [x] Classes for stores, functions for rules? (A2; drafted: yes)
- [x] `status.stage` replaces `_hasStarted` / `_hasEnded`? (A2; drafted: yes)
- [x] Zone ids as strings like `hand:1`? (A3; drafted: strings)
- [x] Work out a collection's set from its cards instead of storing it? (A3; drafted: work it out)

### Cards (C1, C2)
- [x] Definitions as a JS module rather than JSON? (C1; drafted: JS)
- [x] Every property card lists `sets` as an array? (C1; drafted: yes)
- [x] Double the Rent played together with the rent card in one `playAction`, using 2 actions? (C2; drafted: yes)
- [x] Houses and hotels get their own `addBuilding` command? (C2; drafted: yes)

### Turns and requests (D1, D2, D3)
- [x] Turn ends only on `endTurn`, never on its own after the 3rd action? (D1; drafted: yes)
- [x] Drawing stays a command (`drawCards`)? (D1; drafted: yes)
- [x] `pay` counts as the target giving in; `giveIn` for the author and non-payment kinds? (D2; drafted: yes)
- [x] Command names `sayNo` / `giveIn` / `pay`? (D2; drafted: yes)
- [x] Keep the "every card offered must be needed" payment rule? (D3; drafted: yes)
- [x] Author places received properties with `placeProperty`? (D3; drafted: yes)
- [x] Houses and hotels from a broken set move to the bank? (D3; drafted: yes)

### Multiplayer (E1, E2, E3)
- [ ] Emit both small (`cardMoved`) and meaningful (`requestOpened`) events? (E1; drafted: both)
- [x] Full view on join/reconnect, events after? (E2; drafted: yes)
- [x] Shuffle card ids at deck build? (E2; drafted: no, redact instead)
- [x] Save by replaying commands rather than snapshots? (E3; drafted: replay)

### Layout and tests (F1, F2, Z1)
- [x] Keep tests in their own `tests/` folder? (F1; drafted: yes)
- [ ] Tests assert through `getView` rather than state? (F2; drafted: yes)
- [x] Does Z1 read the way game tests should read? (Z1; yes)

## Log

- **2026-11-28, rev 1**: first proposals (A1–F2, Z1, build order), drafted after a full read of the engine and its tests.
- **2026-11-28, decisions**: everything marked Yes except E1 and F2 (left Undecided). Drafted answers accepted for every Yes proposal. Minimal E1 and F2 pulled in because accepted proposals depend on them. Build started: see [build-plan.md](build-plan.md).
- **2026-11-28, build**: rules settled while building (all within the agreed proposals):
  - A complete collection refuses further property cards (`CARD_DOESNT_FIT`); a collection of only super wilds can still overfill, so "complete" means at least the set size.
  - A super wild stays ambiguous, can't be flipped, and takes the set of the collection it's in. Only a non-super wild flips, in hand or alone in its collection.
  - Rent on an overfilled collection is capped at the set size. Cards worth 0 can't be paid.
  - A wrong command for the situation (a target using `giveIn` on a payment, an author using `pay`) is refused with `BAD_COMMAND`.
  - Steal and swap can't take from a complete set. Deal Breaker takes a complete set with its buildings, as a new collection for the thief straight away (not through `pending`).
  - The draw-two ability is named `drawCards` (from the card data) rather than `drawExtra`.
  - Built as decided: the old engine was moved to `src/legacy/`, its tests ported, then both deleted.
