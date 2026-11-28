# About

PlayDealGame is an open source implementation of the much loved card game "Monopoly Deal".
This is a rewrite (work in progress) of [PlayDealGameLegacy](https://github.com/ruttyj/PlayDealGameLegacy) my first ever online multiplayer game.

This game will be compatible with free Heroku hosting.

# Current Progress

-   Game Engine (`server/PlayDeal`)
    -   ✔️players
    -   ✔️hands
    -   ✔️banks
    -   ✔️collections
    -   ✔️cards
        -   ✔️currency
        -   ✔️property
        -   ✔️wild cards
        -   ✔️action cards
    -   ✔️commands (every move goes through `dispatch`)
    -   ✔️turns
        -   ✔️turn phases
        -   ✔️discarding down to the hand limit
    -   ✔️requests
        -   ✔️rent, birthday and debt collector
        -   ✔️steal, swap and deal breaker
        -   ✔️saying "No" (and "No" to a "No")
    -   ✔️payments (cash and property)
    -   ✔️houses and hotels
    -   ✔️winning
    -   ✔️player views (hidden cards stay hidden)
    -   ✔️save and load
-   Server (not started)
    -   Heroku
    -   Listeners
-   Client (not started)
    -   React
    -   P5js

# To Run Tests

Needs Node 20. From the repository root:

    cd server/PlayDeal
    npm install
    npm test

`npm test` runs every `tests/**/*.test.js` file with mocha and exits non-zero if any test fails.

