# @play/ui-kit

The shared look and moving parts of the Play web client and its game tables: design tokens,
the one card template, piles, the hand fan, zones, seats, the turn ring, the bottom sheet,
motion presets, card flights between zones, and haptic/sound cues. It follows the UI decisions
in [docs/plans/platform/ui/decisions.md](../../docs/plans/platform/ui/decisions.md) (A1, A2, A3,
F1, F2, G1); the IDs below refer to that file.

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
`rounded-sheet` 28) and `shadow-card` / `shadow-raised` / `shadow-sheet` / `shadow-glow`.

## Tokens (`tokens.js`)

`surface`, `gameAccent` (platform violet, PlayDeal brass, PlayCount teal, PlayFlip coral),
`status`, `text`, `paper`, `hairline`, `avatarColors`, `fonts`, `typeScale`, `spacing`, `radii`,
`elevation`, `cardWidths` (xs 30, sm 44, md 64, lg 84, xl 104). Helpers: `accentFor(gameId)`,
`accentVariables(hex)`, `colorVariables()`. Every colour is also a CSS variable (`--ink-2`,
`--acc`, `--acc-rgb` …); a test keeps `ui-kit.css` and `tokens.js` in step.

## Components

| Component | Props | Notes |
| --- | --- | --- |
| `GameTheme` | `gameId`, `className?` | Sets `--acc` for everything inside; unknown ids get the platform accent. |
| `Card` | `face`, `size` ('xs'…'xl'), `selected`, `targetable`, `disabled`, `onTap?`, `backTone?` | A3 ivory frame. `face: null` draws the shared back. With `onTap` it is a button (`aria-pressed` = selected). |
| `Pile` | `zoneId?`, `top`, `count`, `size`, `label?`, `emptyLabel?`, `showCount`, `targetable`, `onTap?` | Top card + depth + count badge; `top` undefined or `count` 0 draws a dashed empty slot (still targetable). |
| `Hand` | `cards: [{ id, face, disabled? }]`, `selected` (id, array or Set), `onSelect?(id)`, `size`, `zoneId?`, `hiddenIds?` | Fan that tightens to fit its width, then scrolls. Selected cards lift. Pure layout: `fanLayout({ count, cardWidth, containerWidth })`. |
| `Zone` | `zoneId?`, `label?`, `targetable`, `plain`, `onTap?` | A region and flight anchor; targetable zones glow and take tap/Enter (G1 "select, then tap where it goes"). |
| `Seat` | `playerId`, `name`, `color`, `ready`, `offline`, `host`, `isMe`, `isTurn`, `turnProgress?`, `onTap?`, `caption?`, `size` | Avatar + name; registers `seat:<playerId>` as a flight anchor. |
| `Avatar` | `name`, `color`, `size`, `ready`, `offline`, `host` | Initials on the seat colour. Helpers: `initialsOf(name)`, `seatColor(seat)`. |
| `TurnTimerRing` | `progress` (0..1) **or** `deadline` + `totalMs` | Conic ring in the accent, red under 20%. Keeps running under reduced motion (it is information). |
| `Sheet` | `open`, `onOpenChange`, `title`, `description?`, `dismissible`, `footer?` | Radix Dialog bottom sheet; drag the handle down to close; fades under reduced motion. |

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
can be an anchor with `ref={useZoneAnchor(zoneId)}`. Redacted moves (`cardId: null`) fly face
down. This is the basic version: the view has already updated when the flight starts, so hide
arriving cards with `inFlight` (a Set of card ids). The F1 "update the view after landing"
queue is not built yet.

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
