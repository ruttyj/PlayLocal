import { assert } from 'chai';
import { GameRuntime, RequestStore, EventLog } from '@play/core';
import { playFlip } from '../src/index.js';
import { startRound } from '../src/round.js';
import { DECK, DISCARD, lineZoneId } from '../src/table.js';

// Test helpers: start a match, rig the deck, send commands, and a scripted bot.

const startMatch = ({ players = [1, 2, 3], seed = 'playflip', options = {} } = {}) => {
    return GameRuntime.create(playFlip, { players, seed, options });
};

const ignoreEvents = { emit() {} };

const expectOk = (result) => {
    assert.isTrue(result.ok, JSON.stringify(result.error));
    return result;
};

const expectRefused = (result, code) => {
    assert.isFalse(result.ok, 'expected the command to be refused');
    assert.equal(result.error.code, code, result.error.message);
    return result;
};

// --- Rigging the table (test setup only: skips every rule) -----------------

// Moves the first card with this key found in fromZoneId on top of toZoneId. Returns its id.
const moveCard = (state, key, fromZoneId, toZoneId) => {
    for (const cardId of state.zones.cardsIn(fromZoneId)) {
        if (state.cards.get(cardId).key === key) {
            state.zones.move(cardId, toZoneId, ignoreEvents);
            return cardId;
        }
    }
    throw new Error(`No ${key} in ${fromZoneId}`);
};

// Every card back in the deck and the discard pile empty. The deck is in id order from the
// top (0, 1, 2, 2, 3, ...), so whatever a test draws past its rigged cards is predictable.
const gatherAllCards = (state) => {
    for (const cardId of [...state.cards.ids()].reverse()) {
        state.zones.move(cardId, DECK, ignoreEvents);
    }
};

// Puts these card keys on top of the deck so they are drawn in the order listed.
const stackDeck = (state, keys) => {
    for (const key of [...keys].reverse()) {
        moveCard(state, key, DECK, DECK);
    }
};

// Throws away the match's current round and starts round 1 again on a rigged table, without
// running the deal yet. See rigRound for the fields. Returns the state.
const resetRound = (runtime, { dealerId, deck = [], lines = {}, totals = {} }, events) => {
    const state = runtime.getStateForTests();
    const dealer = dealerId === undefined ? state.players[state.players.length - 1] : dealerId;

    gatherAllCards(state);
    for (const [playerId, keys] of Object.entries(lines)) {
        for (const key of keys) {
            moveCard(state, key, DECK, lineZoneId(Number(playerId)));
        }
    }
    stackDeck(state, deck);
    Object.assign(state.totals, totals);

    state.requests = new RequestStore();
    state.round = null;
    state.winners = null;
    startRound(state, dealer, events);
    return state;
};

// Deals a fresh round from a rigged table:
//   dealerId  default the last player, so the deal and the first turn start with the first
//   deck      the card keys drawn first, in order (the deal takes one per player, starting
//             left of the dealer, then hits take the rest)
//   lines     { playerId: [keys] } put in front of players before the deal
//   totals    { playerId: n } overrides the match totals
// Returns the events of the deal.
const rigRound = (runtime, rig = {}) => {
    const events = new EventLog();
    const state = resetRound(runtime, rig, events);
    playFlip.phases.settle(state, null, events);
    return events.flush();
};

// The same with no deal: every player starts with just their `lines`, and the first turn
// starts at once.
const rigRoundWithoutDeal = (runtime, rig = {}) => {
    const state = resetRound(runtime, rig, ignoreEvents);
    state.round.tasks = [];
    playFlip.phases.settle(state, null, ignoreEvents);
};

// --- Reading the table ----------------------------------------------------

const lineKeys = (runtime, playerId) => {
    const state = runtime.getStateForTests();
    return state.zones.cardsIn(lineZoneId(playerId)).map(cardId => state.cards.get(cardId).key);
};

const discardKeys = (runtime) => {
    const state = runtime.getStateForTests();
    return state.zones.cardsIn(DISCARD).map(cardId => state.cards.get(cardId).key);
};

const statusOf = (runtime, playerId) => {
    return runtime.getStateForTests().round.statuses[playerId];
};

const eventsOfType = (events, type) => {
    return events.filter(event => event.type === type);
};

// --- Commands -------------------------------------------------------------

const hit = (runtime, playerId) => {
    return runtime.dispatch({ type: 'hit', playerId });
};

const stay = (runtime, playerId) => {
    return runtime.dispatch({ type: 'stay', playerId });
};

// Answers the choice open on playerId with targetPlayerId.
const choose = (runtime, playerId, targetPlayerId) => {
    const choice = runtime.view(playerId).choice;
    return runtime.dispatch({ type: 'chooseTarget', playerId, requestId: choice.requestId, targetPlayerId });
};

// --- A scripted bot -------------------------------------------------------

// Picks a target for an open choice: a Lock In or Triple Draw goes to the best-placed rival
// (by total) where there is one, a Lifeline to the first player offered.
const pickTarget = (botView) => {
    const { choice, players } = botView;
    const rivals = choice.options.filter(playerId => playerId !== botView.viewerId);
    if (rivals.length === 0) {
        return choice.options[0];
    }

    let best = rivals[0];
    for (const playerId of rivals) {
        const total = players.find(player => player.playerId === playerId).total;
        const bestTotal = players.find(player => player.playerId === best).total;
        if (total > bestTotal) {
            best = playerId;
        }
    }
    return best;
};

// The command a simple bot sends, chosen only from its own view and legalActions: it hits
// until its round score reaches stayAt, then stays. null when it has nothing to do.
const botCommand = (runtime, playerId, stayAt) => {
    const legal = runtime.legalActions(playerId);
    if (legal.length === 0) {
        return null;
    }

    const botView = runtime.view(playerId);
    if (legal.includes('chooseTarget')) {
        return { type: 'chooseTarget', playerId, requestId: botView.choice.requestId, targetPlayerId: pickTarget(botView) };
    }

    const me = botView.players.find(player => player.playerId === playerId);
    if (me.roundScore >= stayAt) {
        return { type: 'stay', playerId };
    }
    return { type: 'hit', playerId };
};

// Plays the match to the end with every seat a bot. Returns the number of commands sent.
// Throws when nobody can act, a command is refused, or the match runs past maxCommands.
const playOutWithBots = (runtime, { stayAt = 20, maxCommands = 20000 } = {}) => {
    const players = runtime.getStateForTests().players;
    let sent = 0;

    while (runtime.outcome() === null) {
        if (sent >= maxCommands) {
            throw new Error(`Match still going after ${maxCommands} commands`);
        }

        const commands = players.map(playerId => botCommand(runtime, playerId, stayAt)).filter(Boolean);
        if (commands.length !== 1) {
            throw new Error(`Expected exactly one player able to act, found ${commands.length}`);
        }
        expectOk(runtime.dispatch(commands[0]));
        sent += 1;
    }
    return sent;
};

export {
    playFlip,
    startMatch,
    expectOk,
    expectRefused,
    moveCard,
    rigRound,
    rigRoundWithoutDeal,
    lineKeys,
    discardKeys,
    statusOf,
    eventsOfType,
    hit,
    stay,
    choose,
    playOutWithBots,
};
