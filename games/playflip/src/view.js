import { zoneLayout, numberCardsInLine, holdsLifeline, DECK } from './table.js';
import { statusOf, roundScoreOf } from './round.js';
import { openChoice } from './choices.js';
import { phases } from './phases.js';

// What one player sees. Every card on the table is face up, so the zones show everything but
// the deck, which shows only its count. What the deck still holds is public all the same (the
// whole deck minus every card in sight), so deckRemaining counts it by card key, never in
// order. A choice in progress is shown to everyone (who is choosing, for which card), and its
// request id, options and the command types that answer it (allowedResponses) only to the
// chooser.
//
//   {
//     viewerId, phase,
//     zones:   { deck: { count }, discard: { count, cards }, 'line:<id>': { count, cards } },
//     round:   { number, dealerId, turnPlayerId, luckySevenBy },
//     players: [{ playerId, status, total, roundScore, numberCount, hasLifeline }] in seat order,
//     choice:  null | { kind, chooserId, cardId, requestId?, options?, allowedResponses? },
//     deckRemaining: { KEY: count } for every key still in the deck,
//     lastRound: null | { number, scores, statuses, luckySevenBy },
//     winners: null | [playerId],
//     options: { targetScore, luckySevenBonus },
//     definitions: { KEY: definition },
//   }

const viewPlayer = (state, playerId) => {
    return {
        playerId,
        status: statusOf(state, playerId),
        total: state.totals[playerId],
        roundScore: roundScoreOf(state, playerId),
        numberCount: numberCardsInLine(state, playerId).length,
        hasLifeline: holdsLifeline(state, playerId),
    };
};

const viewChoice = (state, viewerId) => {
    const request = openChoice(state);
    if (request === null) {
        return null;
    }

    const choice = { kind: request.kind, chooserId: request.targetId, cardId: request.payload.cardId };
    if (request.targetId === viewerId) {
        choice.requestId = request.id;
        choice.options = [...request.payload.options];
        choice.allowedResponses = ['chooseTarget'];
    }
    return choice;
};

// How many of each card key the deck holds (keys with none are left out).
const deckRemaining = (state) => {
    const counts = {};
    for (const cardId of state.zones.cardsIn(DECK)) {
        const key = state.cards.get(cardId).key;
        counts[key] = (counts[key] ?? 0) + 1;
    }
    return counts;
};

const view = (state, viewerId) => {
    const { number, dealerId, turnPlayerId, luckySevenBy } = state.round;
    return {
        viewerId,
        phase: phases.current(state),
        zones: zoneLayout.viewFor(state, viewerId),
        round: { number, dealerId, turnPlayerId, luckySevenBy },
        players: state.players.map(playerId => viewPlayer(state, playerId)),
        choice: viewChoice(state, viewerId),
        deckRemaining: deckRemaining(state),
        lastRound: structuredClone(state.lastRound),
        winners: structuredClone(state.winners),
        options: structuredClone(state.options),
        definitions: state.cards.definitionsInPlay(),
    };
};

export { view };
