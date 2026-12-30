# Play

Play is a small open source platform for card games with friends. One person runs the **launcher** on their computer. It starts a game server and shares it through a Cloudflare quick tunnel, and friends join from a link or QR code on their phones. Nothing needs to be installed on the phones.

Each room has a lobby where the players pick a game, and they can switch games between matches. Three games are built in. They borrow well-known card-game mechanics but use their own names, cards and art:

| Game | Players | In short |
| --- | --- | --- |
| **PlayDeal** | 2–5 | Bank money, charge rent, steal sets, and be first to complete three districts. |
| **PlaySkip** | 2–6 | Build the shared piles from 1 to 12 and be first to empty your stock pile. |
| **PlayFlip** | 2–8 | Push your luck: hit or stay, and a repeated number busts you. |

This project is a rewrite of [PlayDealGameLegacy](https://github.com/ruttyj/PlayDealGameLegacy), my first online multiplayer game.

## The launcher

<p align="center">
  <img src="docs/images/launcher.png" alt="The Play launcher while hosting: status, share link with QR code, the host's seat and the open rooms" width="420">
</p>

The desktop launcher (Electron) runs the server and the tunnel. It shows the share link and its QR code, opens the host's own seat in the browser, and lists the open rooms on the server.

## Joining a room

<p align="center">
  <img src="docs/images/home.png" alt="Home screen: host a room or join with a code" width="240">
  &nbsp;
  <img src="docs/images/game-picker.png" alt="Choosing a game and its options" width="240">
  &nbsp;
  <img src="docs/images/lobby.png" alt="Room lobby with the chosen game and ready players" width="240">
</p>

Friends open the invite link, pick a name, and land in the lobby. The room's host chooses the game and its options, everyone taps Ready, and the host starts the match.

## The games

### PlayDeal

<p align="center">
  <img src="docs/images/playdeal.png" alt="PlayDeal table: opponents, draw pile, your districts and bank, and your hand" width="300">
</p>

Lay properties into districts, bank money, and play action cards to charge rent, collect debts, steal or swap properties, or take a whole set. Any request can be answered with a "No", which can itself be answered with another "No". Houses and hotels raise a district's rent.

### PlaySkip

<p align="center">
  <img src="docs/images/playskip.png" alt="PlaySkip table: four shared build piles, your stock and discard piles, and your hand" width="300">
</p>

Build the four shared piles upward from 1 to 12, using cards from your hand, your stock and your discard piles. A +1 goes on any build pile and counts as the next number. Discard a card to end your turn. The first player to empty their stock pile wins. If every other player approves, you can take back your last build, as long as it brought out no new card, or your discard, until the next player makes a move.

Add **Swap** under **Action cards** in the deck editor to bring an **Action** pile to the table. Play Swap there, select any number of remaining hand cards up to the draw pile’s count, and tap **Confirm** on the Action pile to draw one replacement for each (or **Keep hand** to swap none). The old cards and the Swap then shuffle back into the deck and your turn continues. Playing Swap locks in earlier plays.

The host can change how many cards a hand holds and how many discard piles each player has, and build decks: how many there are of each card, with special cards of their own that change a pile's number, such as +2, −1, ×3 or ÷2, a ±2 that goes up or down as its player likes, or a ×÷2 that multiplies or divides. Decks are saved to use, change or copy later.

### PlayFlip

<p align="center">
  <img src="docs/images/playflip.png" alt="PlayFlip table: every player's row of cards, and your round with Hit and Stay" width="300">
</p>

On your turn, hit to flip another card or stay to bank your round's points. Flip a number you already hold and you bust. Seven different numbers end the round with a bonus. Modifier and action cards (Lock In, Triple Draw, Lifeline) change the odds. The first player to reach the target score wins.

### Results

<p align="center">
  <img src="docs/images/results.png" alt="Results screen with the ranking, Rematch and Back to lobby" width="240">
</p>

When a match ends, everyone sees the ranking. From there the table can start a rematch or go back to the lobby to pick another game.

## How it's built

An npm workspaces monorepo (Node 20+, ESM throughout):

```
packages/
  core/        @play/core       the game kernel: commands, guards, zones, phases, views, replay (no I/O)
  protocol/    @play/protocol   messages and error codes shared by the server and the client
  ui-kit/      @play/ui-kit     design tokens and card, pile and hand components
games/
  playdeal/    @play/game-playdeal
  playskip/    @play/game-playskip
  playflip/    @play/game-playflip
  _example/    @play/game-example   Climb: a tiny game showing how a game is built on core
apps/
  server/      Express 5 + ws + better-sqlite3: rooms, matches, identity, realtime
  web/         Vite + React mobile-first client: home, lobby, game tables, results
  desktop/     Electron launcher: runs the server and a Cloudflare quick tunnel
e2e/           Playwright: whole matches played through the real UI on phone-sized browsers
```

Every game is a `GameDefinition` on `@play/core`, and that definition is the only thing the server knows about a game. Every move goes through one `dispatch` entry point, which guards it, applies it, emits events and appends it to a command log. Each seat gets its own redacted view, so hidden cards stay hidden. Matches are saved as their command log and rebuilt by replay, so they survive a server restart.

The design notes live in [docs/plans](docs/plans/README.md), starting with the [platform plan](docs/plans/platform/PLAN.md).

## Running it

Needs Node 20 or newer. From the repository root:

    npm install

**The launcher** (builds the web client and the launcher, fetches `cloudflared`, then starts Electron):

    npm run desktop

**The launcher, for development**, with live reload for everyone playing:

    npm run dev

Press "Start hosting" as usual. Edits to the web client show up at once on every connected device, through the tunnel too, and edits to the server or a game's rules restart the server, which matches survive. It keeps its own settings and data, apart from an installed launcher's. While hosting this way, anyone with the link can read the web client's source. Changes to `apps/desktop/src/main` need a restart.

**Server and client separately**, for development:

    npm run build -w @play/web     # the client, served by the server from apps/web/dist
    npm start -w @play/server      # http://localhost:7100

or, with hot reload, run the server and then `npm run dev -w @play/web` (Vite on http://localhost:5173, with `/api` proxied to the server). The server's settings are environment variables, documented at the top of [apps/server/src/config/config.js](apps/server/src/config/config.js).

**A desktop installer**:

    npm run desktop:dist

## Tests

    npm test             # every workspace's unit tests
    npm run e2e          # end-to-end: real server, phone-sized Chromium, whole matches played by tapping

## Screenshots

The pictures in this README are taken by playing real matches through the UI:

    npm run screenshots

It builds the launcher page and the web client, then writes the images to `docs/images`.
