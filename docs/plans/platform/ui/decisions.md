# Play Platform UI decisions

The decision record for the web client's look and feel (`apps/web`, `@play/ui-kit` and each game's
`client/` table): visual identity, the shell from invite link to rematch, the three portrait tables,
and the shared motion and input rules. This is Phase 2D of [../PLAN.md](../PLAN.md). The mockups
and full code samples are in [proposals.html](proposals.html), and the IDs below (A1, B1...) refer
to it. This file is updated as decisions are made.

Last updated: 2026-11-28

## Proposal status

Most proposals offer options (A, B, C); the page's recommended option is in brackets.

| ID | Proposal | Option | Decision |
|---|---|---|---|
| A1 | Art direction and palette (A Midnight Table, B Harbour Brass, C Pop Slate) | (A) | Provisional: recommended option (user said resume without picking, 2026-11-30) |
| A2 | Typography (A Inter only, B Inter + Barlow Condensed, C Fraunces + Inter) | (B) | Provisional: recommended option (user said resume without picking, 2026-11-30) |
| A3 | Card template system: faces and back (A Ivory framed, B Dark glass, C Full-bleed colour) | (A) | Provisional: recommended option (user said resume without picking, 2026-11-30) |
| B1 | Join by link and name entry (A Join screen, B Name sheet over live lobby, C Seat first, name later) | (B) | Provisional: recommended option (user said resume without picking, 2026-11-30) |
| B2 | Room lobby (A One long scroll, B Tabs, C Game hero) | (C) | Provisional: recommended option (user said resume without picking, 2026-11-30) |
| B3 | Results and rematch (A Results screen, B Sheet over final table) | (A) | Provisional: recommended option (user said resume without picking, 2026-11-30) |
| C1 | PlayDeal table layout, portrait (A Stacked bands, B Focus carousel, C Hand drawer) | (A) | Provisional: recommended option (user said resume without picking, 2026-11-30) |
| C2 | PlayDeal targeting, paying and Nope (A Step sheet, B Aim on table, C Table for one pick, sheet for more) | (C) | Provisional: recommended option (user said resume without picking, 2026-11-30) |
| D1 | PlayCount table layout, portrait (A Builds in the middle, B Your board first) | (A) | Provisional: recommended option (user said resume without picking, 2026-11-30) |
| E1 | PlayFlip table layout, portrait (A Everyone's line, B Spotlight) | (A) | Provisional: recommended option (user said resume without picking, 2026-11-30) |
| F1 | Card flights and turn indicator (A Physical, B Snappy, C Cinematic) | (A, with C for big moments) | Provisional: recommended option (user said resume without picking, 2026-11-30) |
| F2 | Haptics, sound and reduced motion (A Full cue table, B Minimal) | (A) | Provisional: recommended option (user said resume without picking, 2026-11-30) |
| G1 | Tap-to-select, tap-to-target model (A Select then verb, B Select then tap where it goes) | (B) | Provisional: recommended option (user said resume without picking, 2026-11-30) |
| Z1 | A PlayDeal turn, end to end (worked example) | - | Undecided |

## Decided conventions

These come from PLAN.md §0, §1d and §4, and bind every proposal.

### Identity
- Original identity, borrowed mechanics only: no reference-game names, art, card text, logos, trade
  dress or look. That includes colour codings people would recognise (for example number cards
  grouped into colour bands by value).
- PlayDeal uses the Port Merrow districts and action names in `../playdeal-naming.md`.

### Scope (v1)
- No chat and no emotes.
- Host controls are exactly kick, choose game, set options and start. No pause, undo or house rules.
- No spectators; a player arriving mid-match waits for the lobby.

### Platform
- Mobile-first, portrait-first, dark theme first. Landscape and desktop reuse the same components in
  wider layouts (a later round).
- Tap-to-select and tap-to-target is the primary input; drag is an enhancement that sends the same
  command.
- Game UIs are plugins: each `games/*/client` exports `{ id, Table, RulesSheet, Thumbnail }`, lazy
  loaded by `gameId`.
- Guest identity with a reconnect cookie; joining needs no account.
- Stack: Vite, React 18, Tailwind with design tokens, Radix, framer-motion, TanStack Query, Zustand
  WebSocket store, react-router, sonner.

## Rejected

| What | Why |
|---|---|
| (none yet) | |

## Open questions

### Needed by other tracks first
- [ ] Add `legalMoves(state, playerId)` to `GameDefinition` and each player's view: one entry per
  possible move with `cardId`, `command`, a destination `to` (a zone id or a client-drawn area such
  as `play`) and optional `picks`. (G1, C2, Z1; drafted: yes, alongside `legalActions`. Server track
  2C and game tracks 2A/2B would provide it.)
- [ ] The view carries an open request in full: kind, from, to, amount, Nope chain, whether the
  viewer can Nope, and a server deadline `respondBy`. (C2, Z1; drafted: yes.)

### Visual identity
- [ ] Light theme in v1? (A1; drafted: no, dark only, tokens ready for one later)
- [ ] PlayDeal accent brass or harbour sea green? (A1; drafted: brass)
- [ ] Uppercase display headings? (A2; drafted: only game names and big moments)
- [ ] A glyph per district for colour-blind play? (A3; drafted: yes, in the band)
- [ ] Money as a coin and number, or a named currency? (A3; drafted: coin and number only)
- [ ] Illustrations per district? (A3; drafted: glyph-only for v1)

### Shell
- [ ] Avatar colour picker or colour by seat? (B1; drafted: picker, no duplicates)
- [ ] Room deep links by code `/r/K7Q4`? (B1; drafted: yes)
- [ ] Host's Start counts as their ready? (B2; drafted: yes)
- [ ] Host can start without everyone ready? (B2; drafted: no)
- [ ] Game thumbnails drawn from real ui-kit cards? (B2; drafted: yes, the plugin's `Thumbnail`)
- [ ] Non-hosts can send the room back to the lobby? (B3; drafted: no)
- [ ] Session scoreboard across rematches? (B3; drafted: yes, from `stats`)

### Tables
- [ ] PlayDeal opponent strip at 5 opponents: shrink or scroll? (C1; drafted: shrink up to 4, scroll from 5)
- [ ] PlayDeal last-play line plus a log sheet? (C1; drafted: yes)
- [ ] Fixed response window so holding a Nope can't be inferred? (C2; drafted: yes)
- [ ] Response window length? (C2; drafted: 15s, then auto-accept)
- [ ] Pre-select payment cards? (C2; drafted: yes, with Clear)
- [ ] PlayCount "next N" hint under builds? (D1; drafted: yes)
- [ ] PlayCount auto-draw at turn start with no button? (D1; drafted: yes)
- [ ] PlayFlip bust-risk hint? (E1; drafted: no for v1)
- [ ] PlayFlip Hit on the right, left-handed setting later? (E1; drafted: yes)

### Motion, feedback and input
- [ ] Turn time limit as a lobby option (off, 30, 60, 90s; default 60s)? (F1; drafted: yes)
- [ ] Same flight speed on other players' turns? (F1; drafted: yes)
- [ ] Sound on by default at 70%? (F2; drafted: yes, mute always in the top bar)
- [ ] Sound source: CC0 pack or generated? (F2; drafted: CC0 pack)
- [ ] Confirm bar only on moves with a target? (G1; drafted: yes)

## Log

- **2026-11-28, rev 1**: first proposals: A1–A3 visual identity, B1–B3 shell, C1–C2 PlayDeal,
  D1 PlayCount, E1 PlayFlip, F1–F2 motion and feedback, G1 input model, Z1 worked example, and a
  build order. Helper code on the page (`planFlights`, `targetsFor`, `resolveTap`, `pickingMode`,
  `lobbyAction`, `cueFor`) checked in the page against 28 stub cases.
