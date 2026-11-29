# PlayDeal card naming

PlayDeal keeps the reference game's card counts, values, set sizes and rent tables exactly
(PLAN.md §4 item 7), but every name is our own. This file records what each card is called now
and which concept it stands for. Mechanics did not change.

## Theme

Every property is a place in **Port Merrow**, a made-up harbour city. Each colour set is one of
its districts. The district name is display data on each entry of `PROPERTY_SETS`
(`games/playdeal/src/cards/propertySets.js`, field `name`); the set codes (`blue`, `green`, ...)
are unchanged and remain the mechanical identity of a set.

## Property sets and cards

Card ids (`PROPERTY_<COLOUR>_<n>`) did not change, only the display names.

| Set code | Role | District | Cards |
| --- | --- | --- | --- |
| `blue` | 2-card top set | Summit Heights | Skyline Penthouse, Cliffside Villa |
| `green` | 3-card, value 4 | Greenbelt | Fernwood Estate, Willow Commons, Mossgate Manor |
| `yellow` | 3-card, value 3 | Market Quarter | Corn Exchange, Saffron Arcade, Guildhall Lofts |
| `red` | 3-card, value 3 | Old Town | Lantern Row, Clocktower Square, Ember Lane |
| `orange` | 3-card, value 2 | Orchard End | Cider Mill, Pumpkin Patch, Apricot Yard |
| `black` | 4-card transport set | Transit Lines | Harbour Ferry, Crosstown Tram, Night Bus, Hilltop Cable Car |
| `purple` | 3-card, value 2 | Arts District | Velvet Theatre, Gallery Walk, Plum Street Studios |
| `cyan` | 3-card, value 1 | Waterfront | Tidepool Pier, Gull Beach, Lighthouse Point |
| `pink` | 2-card utility set | Utilities | Brightwire Grid, Clearwell Reservoir |
| `brown` | 2-card bottom set | Backstreets | Rag Alley, Tin Yard |

The old property names were the legacy engine's own jokes, but some leaned on real brands
(a fast-food nickname, a ride-hailing pun), so the whole set was replaced with the theme above.

## Action cards

| Concept (reference game) | Old id | New id | New name |
| --- | --- | --- | --- |
| Take a complete set | `DEAL_BREAKER` | `HOSTILE_TAKEOVER` | Hostile Takeover |
| One player pays 5 | `DEBT_COLLECTOR` | `DEBT_CALL` | Debt Call |
| Everyone pays 2 | `BIRTHDAY` | `BLOCK_PARTY` | Block Party |
| Cancel an action | `NOPE` | `NOPE` (unchanged) | Nope |
| Double a rent charge | `DOUBLE_THE_RENT` | `RENT_HIKE` | Rent Hike |
| Draw two cards | `DRAW_CARDS` (unchanged) | | Draw Cards (unchanged) |
| Take one property | `STEAL_PROPERTY` (unchanged) | | Steal Property |
| Swap one property | `SWAP_PROPERTY` (unchanged) | | Swap Properties |

Plain descriptive names stay: Rent (all rent cards), House, Hotel, and the cash and wild
property cards (which have no name).

## Where the old names may still appear

- `docs/plans/engine-architecture/` is history; its old card ids were left as written.
- `PLAN.md` names the reference game in its identity rule; that is the rule itself, not branding.
