# PlayDeal engine architecture

A target shape for the game engine in `server/PlayDeal/src`, so a server and clients can sit on top of it:
one command entry point with guards and error codes, data-only game state with card zones, cards as data
with ability modules, derived turn phases, a "No" chain for requests, events and per-player views, and
save/load by replay. It's designed to be reached in small steps, with the tests passing at each one.

**Status:** Built. All Yes proposals are in `server/PlayDeal/src` (303 tests passing); nothing committed yet. E1 and F2 are still undecided beyond their minimal form.

## Files

- [proposals.html](proposals.html): the proposals page, with diagrams, code, and a decision box per proposal. Open it in a browser.
- [decisions.md](decisions.md): the decision record, the source of truth.
- [build-plan.md](build-plan.md): how the agreed design is built, in pieces, with shared interfaces.
