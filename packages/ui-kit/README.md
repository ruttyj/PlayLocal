# @play/ui-kit

The shared look and moving parts of the Play web client and its game tables (the desktop launcher uses its stylesheet): design tokens,
the room, glass and button surfaces, the one card template, piles, the hand fan, zones, seats, the turn ring, the bottom sheet,
motion presets, card flights between zones, and haptic/sound cues. It follows the UI decisions
in [docs/plans/platform/ui/decisions.md](../../docs/plans/platform/ui/decisions.md) (A1, A2, A3,
F1, F2, G1); the IDs below refer to that file. The depth of the surfaces and the cards is from
[docs/plans/ui-depth/decisions.md](../../docs/plans/ui-depth/decisions.md).

Source is plain JSX consumed by Vite directly (no build step). React 18, framer-motion and
`@radix-ui/react-dialog` are peer dependencies.

## Setup

```js
import '@play/ui-kit/styles.css';            // once, in the app entry: tokens + drawn pieces
// tailwind.config.js
import playPreset from '@play/ui-kit/tailwind-preset';
export default { presets: [playPreset], content: [...] };
```

The preset gives `bg-ink-0..4`, `text-tx-0..2`, `bg-acc` / `text-acc` (with opacity:
`bg-acc/20`), `ok`, `bad`, `warn`, `paper`, `border-hair` / `border-hair-2`, `font-ui`,
`font-display`, the A2 type scale (`text-xs` 12 … `text-2xl` 40), radii (`rounded-sm` 10 …
`rounded-sheet` 28) and `shadow-card` / `shadow-raised` / `shadow-sheet`.

## Tokens (`tokens.js`)

`surface`, `gameAccent` (platform violet, PlayDeal brass, PlaySkip teal, PlayFlip coral),
`status`, `text`, `paper`, `hairline`, `avatarColors`, `fonts`, `typeScale`, `spacing`, `radii`,
`elevation`, `cardWidths` (xs 30, sm 44, md 64, lg 84, xl 104). Helpers: `accentFor(gameId)`,
`accentVariables(hex)`, `colorVariables()`. Every colour is also a CSS variable (`--ink-2`,
`--acc`, `--acc-rgb` …); a test keeps `ui-kit.css` and `tokens.js` in step.

## Surfaces (`styles.css`)

| Class | What it is |
| --- | --- |
| `pk-room` | On `<body>`: the navy page with its faint lattice. The page's content needs no z-index, because the lattice is behind it. |
| `glass` | A panel, lit from its top left corner. Its 1px border is transparent, and the lit edge is drawn under it. |
| `well` | A place cut into a panel, such as a field or a link. |
| `btn-primary`, `btn-ghost`, `icon-btn` | A raised button in the accent, a neutral one and a round one: colour, light, shadow, hover, pressed and off. The app adds size, type and border width. |

A surface with a class of its own (a deck's tile, an opponent's panel) uses the variables behind these:
`--glass-fill` and `--glass-shadow` (or `--glass-rim`, without the long shadow, inside something that
scrolls), `--well-fill` and `--well-shadow`, `--raised-fill`,
`--raised-shadow` and `--raised-edge`. There is no `backdrop-filter`: the glass is nearly solid, and
blurring behind it costs time during a game.

The bottom sheet and `MomentBanner` have the same light. What lies over things that scroll or change
gets a solid colour under its glass: `background: var(--glass-fill), var(--ink-2)`.

A card's edge and shadows scale with its `--w`. A rule that replaces a card's `box-shadow` (a ring, say)
keeps its rim of light by including `var(--card-bevel)`. A card with a face in another colour sets its
own `--card-bevel` and `--edge-tone`.

## Components

| Component | Props | Notes |
| --- | --- | --- |
| `GameTheme` | `gameId`, `className?` | Sets `--acc` for everything inside; unknown ids get the platform accent. `useGameAccent()` reads it (portalled parts such as `Sheet` use it). |
| `Card` | `face`, `size` ('xs'…'xl'), `selected`, `chosen`, `targetable`, `disabled`, `onTap?`, `backTone?` | A3 ivory frame. `face: null` draws the shared back. With `onTap` it is a button (`aria-pressed` = selected), laid out like the plain card. `chosen` ticks a card already picked in a multi-step play. |
| `TurningCard` | `face`, `size`, `backTone?` | A card that turns face up as it travels (a draw from the deck); a plain face under reduced motion. |
| `CardRow` | `size`, `gap?`, `emptyText?`, `className?`, children | A row of cards that keeps its gap while they fit, then overlaps them evenly to fit its width (no scrolling). |
| `AnimatedNumber` | `value`, plus any span props | A score that rolls to its new value; jumps under reduced motion. |
| `MomentBanner` | `moment: { key, text, tone?, icon? }` or null | A banner for a moment that belongs to one place (a bust on a line); `tone` is 'bad', 'good' or 'gold'. Absolutely placed. |
| `FullScreenMoment` | `moment: { key, title, detail?, tone?, look?, celebrate? }` or null | A big moment over everything; `look` is 'panel' (default), 'word' or 'stamp' (a quick Nope). Never takes taps; `celebrate` adds rays and sparks (not under reduced motion). |
| `Pile` | `zoneId?`, `top`, `count`, `size`, `label?`, `emptyLabel?`, `showCount`, `targetable`, `onTap?` | Top card + depth + count badge; `top` undefined or `count` 0 draws a dashed empty slot (still targetable). |
| `Hand` | `cards: [{ id, face, disabled? }]`, `selected` (id, array or Set), `onSelect?(id)`, `size`, `cardWidth?` (px, instead of the size's), `zoneId?`, `hiddenIds?`, `dragHandleProps?(id)` | Fan that tightens to fit its width, then scrolls. Selected cards lift. Pure layout: `fanLayout({ count, cardWidth, containerWidth })`. Pass `useCardDrag`'s `handleProps` (or undefined per card) to let cards be dragged. |
| `Zone` | `zoneId?`, `label?`, `targetable`, `chosen`, `plain`, `onTap?` | A region and flight anchor; targetable zones glow and take tap/Enter (G1 "select, then tap where it goes"). |
| `Seat` | `playerId`, `name`, `color`, `ready`, `offline`, `host`, `isMe`, `isTurn`, `turnProgress?`, `onTap?`, `caption?`, `size` | Avatar + name; registers `seat:<playerId>` as a flight anchor. |
| `Avatar` | `name`, `color`, `size`, `ready`, `offline`, `host` | Initials on the seat colour. Helpers: `initialsOf(name)`, `seatColor(seat)`. |
| `TurnTimerRing` | `progress` (0..1) **or** `deadline` + `totalMs` | Conic ring in the accent, red under 20%. Keeps running under reduced motion (it is information). With neither it draws only its children, so no full ring looks like a timer. |
| `Sheet` | `open`, `onOpenChange`, `title`, `description?`, `dismissible`, `footer?` | Radix Dialog bottom sheet; drag the handle down to close; fades under reduced motion. Takes the surrounding `GameTheme` accent although it is portalled. |

`useMediaQuery(query)` follows a CSS media query (for layouts that change shape, not just style).

`useWakeLock()` keeps the device's screen on while the page is showing. Each app calls it once, at its root.

### Dragging a card onto a place: `useCardDrag`

Alongside "select, then tap where it goes", a card can be dragged onto a glowing place. The kit
knows nothing about moves; the table says what a pick-up and a drop mean:

```jsx
const drag = useCardDrag({
    onPickUp: (id) => select(id),                 // a press travelled 6px: select so places glow
    onDrop: (dropKey, id) => goTo(dropKey),       // the glowing place's key, or null for elsewhere
});

<div {...drag.handleProps(card.id)}><Card … /></div>             // a draggable card's wrapper
<button data-targetable="" {...dropTargetProps('build:1')} />   // a place (only glowing ones take drops)
<DragGhost drag={drag} renderCard={(id, style) => <Card … style={style} />} />
```

A press that never travels stays a tap, the click after a drag is swallowed, and Escape cancels
(a drop with null). The place under the pointer gets `data-drop-hover`.

A finger on a draggable card never scrolls the page. In a hand too wide for the screen, moving
sideways scrolls the hand, and moving up or out of the hand drags the card. A mouse always drags.

### Faces

A face is plain data; the game describes, the kit draws:

```js
{ tone, band?, value?, title?, ladder?: [[count, rent]], big?, corner?, label?,
  progress?: { at, of }, ariaLabel? }
```

Content drops out by size (xs shows band and coin only; sm hides the ladder) instead of
shrinking below ~9px.

## Motion (F1)

- `MOTION_PRESETS` `{ physical, bigMoment, reduced }` (flight duration/stagger in ms) and
  `transitions` `{ physical, panel, cinematic, fade }` for framer-motion; `variants`
  `{ rise, pop, fade }` (`hidden` → `shown`).
- `useMotionPreset(kind = 'physical' | 'cinematic')` → `{ reduced, flight, transition, variant(name) }`.
- `useIsMotionReduced()`: the viewer's setting, else `prefers-reduced-motion`.

### Card flights: `useZoneTransitions`

```jsx
<ZoneTransitionProvider>               {/* once around a table */}
    <Pile zoneId="deck" … />           {/* Pile, Zone, Hand and Seat register anchors */}
    <Hand zoneId={`hand:${me}`} hiddenIds={inFlight} … />
</ZoneTransitionProvider>

const { inFlight } = useZoneTransitions(match.events, {
    perPlayerKinds: ['hand', 'bank'],        // moves into another player's hidden zone fly to their seat
    isBigMoment: (events) => events.some((e) => e.type === 'setCompleted'),
    renderCard: (flight, size) => <Card face={flight.cardId === null ? null : faceOf(flight.cardId)} size={size} />,
});
```

Each new `events` array plans flights for its `cardMoved` events (`planFlights(events, board,
preset)`, pure and tested) and draws them in a fixed overlay with transforms only. Any element
can be an anchor with `ref={useZoneAnchor(zoneId)}`; several elements may share a zone id (the
newest one on the page is used). A single card can be an anchor with
`ref={useCardAnchor(cardId)}` (`cardAnchorId(cardId)` names it): a card flies to its own slot when
it has one, else to its zone. Each flight carries `fromZoneId` and `toZoneId`, so `renderCard` can
draw a `TurningCard` for a draw. Redacted moves (`cardId: null`) fly face down. The view has
already updated when the flight starts, so hide arriving cards with `inFlight` (a Set of card
ids). A flight that never runs (a hidden tab, a missing anchor) ends on a timer, so no card is
left hidden.

### Playback: `usePlaybackQueue`

Plays each MatchUpdate's events as steps, one at a time, so quick updates don't cut each other
off and the view's records can wait for their beat:

```js
const playback = usePlaybackQueue(match, {
    planSteps: (match, previous) => [{ arrivingCardIds, holds, patch, pause /* , your own fields */ }],
    holdFor: (step, { reduced }) => ms,
    recordsOf: (previous) => new Map(), // key -> record, e.g. players by id
    reduced,
    onStepStart: (step) => playCues(step),
    onPlayedThrough, // the Table contract's, from the shell
});
// { current, landed, hidden, pausedOn, resume, shown(key, live), pending, isIdle }
```

A step's `arrivingCardIds` stay in `hidden` until it lands (`LAND_MS`). Records whose keys a
queued step `holds` show their previous value through `shown(key, live)` until that step, with its
`patch` applied as it starts. A `pause` waits for `resume()`. Only updates newer than the last
`commandCount` play; a new matchId starts over; a hidden page or a long backlog skips to the end.
`onPlayedThrough(commandCount)` is called once the queue is idle: that is how the shell knows the
final moment has played before it shows the results. The reducer (`playback.js`) is pure.

## Feedback (F2)

- `SHELL_CUES`: the cue table (`turnStarted`, `cardMoved`, `requestOpened`, `commandRefused`,
  `matchWon`, `matchLost`), each `{ who: 'self' | 'target' | 'all', haptic, sound }`. Games
  extend it: `{ ...SHELL_CUES, ...MY_CUES }`.
- `cueFor(event, viewerId, cues, settings)` → `{ haptic, sound, volume }` or null (pure).
- `playCuesFor(events, viewerId, cues?)` plays a batch with the saved settings (one sound per
  name per batch). `playCue`, `playSound(name, volume)`, `vibrate(pattern)` are the parts.
- Sounds are synthesised placeholders (Web Audio) until the CC0 pack is chosen; haptics use
  `navigator.vibrate` where it exists (not iOS).
- Settings, per device in localStorage: `useFeedbackSettings()` →
  `{ muted, volume, haptics, motion: 'system' | 'reduced' | 'full' }`,
  `updateFeedbackSettings(changes)`, `getFeedbackSettings()`.

## Tests

`npm test -w @play/ui-kit` (Vitest + Testing Library, jsdom).
