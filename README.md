# About

PlayDealGame is an open source property-trading card game with its own cards and names.
This is a rewrite (work in progress) of [PlayDealGameLegacy](https://github.com/ruttyj/PlayDealGameLegacy) my first ever online multiplayer game.

This game will be compatible with free Heroku hosting.

# Current Progress

-   Game Engine (`games/playdeal`)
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
        -   ✔️rent, Block Party and Debt Call
        -   ✔️steal, swap and Hostile Takeover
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

    npm install
    npm test

The root `npm test` runs the tests of every workspace. For PlayDeal that is every `games/playdeal/tests/**/*.test.js` file, run with mocha; it exits non-zero if any test fails.

