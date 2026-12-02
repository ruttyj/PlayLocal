import { PlayFlipEvent } from './events.js';
import { DISCARD, lineZoneId, lineCards } from './table.js';
import { scoreCards } from './scoring.js';
import { drawTask } from './tasks.js';

// The round and match layer: who is still in, starting and ending rounds, passing the turn,
// and scoring. state.round is
//   { number, dealerId, turnPlayerId, turnTaken, statuses, luckySevenBy, deckExhausted, tasks }
// where statuses maps each player id to a PlayerStatus, turnTaken is true once the turn player
// has hit or stayed (the turn passes when the card work is done), and tasks is the stack of
// card work still to do (tasks.js).

const PlayerStatus = Object.freeze({
    ACTIVE: 'active',     // still taking cards this round
    STAYED: 'stayed',     // banked by choice
    LOCKED_IN: 'lockedIn', // banked because someone played a Lock In on them
    BUSTED: 'busted',     // drew a duplicate number: scores 0 this round
});

// Seven different numbers in front of one player end the round.
const LUCKY_SEVEN_COUNT = 7;

// --- Seats ------------------------------------------------------------

const playerLeftOf = (players, playerId) => {
    const index = players.indexOf(playerId);
    return players[(index + 1) % players.length];
};

// Every player once, in seat order, starting with firstId: seatsFrom([1, 2, 3], 2) -> [2, 3, 1].
const seatsFrom = (players, firstId) => {
    const index = players.indexOf(firstId);
    return [...players.slice(index), ...players.slice(0, index)];
};

// --- Who is in --------------------------------------------------------

const statusOf = (state, playerId) => {
    return state.round.statuses[playerId];
};

const isActive = (state, playerId) => {
    return statusOf(state, playerId) === PlayerStatus.ACTIVE;
};

const activePlayers = (state) => {
    return state.players.filter(playerId => isActive(state, playerId));
};

// A round ends the moment someone makes a Lucky Seven, once nobody is left taking cards, or
// (very rarely) when every card is on the table and there is nothing left to draw.
const isRoundOver = (state) => {
    return state.round.luckySevenBy !== null
        || state.round.deckExhausted
        || activePlayers(state).length === 0;
};

// --- Scores -----------------------------------------------------------

// What the player's cards are worth right now (their banked score once the round is over).
const roundScoreOf = (state, playerId) => {
    if (statusOf(state, playerId) === PlayerStatus.BUSTED) {
        return 0;
    }
    return scoreCards(lineCards(state, playerId), {
        hasLuckySeven: state.round.luckySevenBy === playerId,
        luckySevenBonus: state.options.luckySevenBonus,
    });
};

// Every player tied on the highest total.
const leadersOf = (state) => {
    const best = Math.max(...state.players.map(playerId => state.totals[playerId]));
    return state.players.filter(playerId => state.totals[playerId] === best);
};

const someoneReachedTarget = (state) => {
    for (const playerId of state.players) {
        if (state.totals[playerId] >= state.options.targetScore) {
            return true;
        }
    }
    return false;
};

// --- Starting a round ---------------------------------------------------

// Everyone is back in. The dealer deals one card to each player, starting on their left and
// ending with themselves; the deal is a draw of 1 per player on the task stack, so an action
// card dealt to someone is resolved before the deal moves on. Whoever sits left of the dealer
// takes the first turn.
const startRound = (state, dealerId, events) => {
    const dealOrder = seatsFrom(state.players, playerLeftOf(state.players, dealerId));
    const statuses = {};
    for (const playerId of state.players) {
        statuses[playerId] = PlayerStatus.ACTIVE;
    }

    const tasks = [];
    for (const playerId of [...dealOrder].reverse()) {
        tasks.push(drawTask(playerId, 1));
    }

    const previousNumber = state.round ? state.round.number : 0;
    state.round = {
        number: previousNumber + 1,
        dealerId,
        turnPlayerId: dealOrder[0],
        turnTaken: false,
        statuses,
        luckySevenBy: null,
        deckExhausted: false,
        tasks,
    };
    events.emit(PlayFlipEvent.ROUND_STARTED, { round: state.round.number, dealerId });
};

// --- Passing the turn ---------------------------------------------------

// The next player after the turn player, in seat order, who is still in. Only called while
// the round is on, so there is always one (possibly the turn player again).
const nextActivePlayer = (state) => {
    const candidates = seatsFrom(state.players, playerLeftOf(state.players, state.round.turnPlayerId));
    return candidates.find(playerId => isActive(state, playerId));
};

const passTurn = (state) => {
    state.round.turnPlayerId = nextActivePlayer(state);
    state.round.turnTaken = false;
};

// --- Ending a round -----------------------------------------------------

const discardLines = (state, events) => {
    for (const playerId of state.players) {
        for (const cardId of state.zones.cardsIn(lineZoneId(playerId))) {
            state.zones.move(cardId, DISCARD, events);
        }
    }
};

// Banks every score (busted players score 0), clears the table, then either ends the match
// (someone reached the target score: the highest total wins, ties share the win) or deals the
// next round with the dealer moved one seat left. The round's record (state.lastRound and the
// roundScored event) keeps how each player finished and who made the Lucky Seven, since the
// next deal resets both.
const finishRound = (state, events) => {
    const scores = {};
    for (const playerId of state.players) {
        scores[playerId] = roundScoreOf(state, playerId);
        state.totals[playerId] += scores[playerId];
    }
    discardLines(state, events);
    const { number, statuses, luckySevenBy } = state.round;
    state.lastRound = { number, scores, statuses: { ...statuses }, luckySevenBy };
    events.emit(PlayFlipEvent.ROUND_SCORED, {
        round: number,
        scores: { ...scores },
        totals: { ...state.totals },
        statuses: { ...statuses },
        luckySevenBy,
    });

    if (someoneReachedTarget(state)) {
        state.winners = leadersOf(state);
        events.emit(PlayFlipEvent.MATCH_OVER, { winners: [...state.winners], totals: { ...state.totals } });
        return;
    }
    startRound(state, playerLeftOf(state.players, state.round.dealerId), events);
};

export {
    PlayerStatus,
    LUCKY_SEVEN_COUNT,
    playerLeftOf,
    statusOf,
    isActive,
    activePlayers,
    isRoundOver,
    roundScoreOf,
    startRound,
    passTurn,
    finishRound,
};
