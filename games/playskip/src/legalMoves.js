import { makeMove } from '@play/core';
import { buildPileZoneId, handZoneId, discardPileZoneId } from './table.js';
import { choicesOf } from './specialCards.js';
import { possiblePlays, swapChoices, isHandEmpty, isGameOver } from './rules.js';
import { lastPlay, playersToAnswer } from './undo.js';

// Every move the player may make now (the definition's legalMoves), for "select a card, then
// tap where it goes": playing a card onto a build pile it fits, discarding a hand card onto
// one of the player's discard piles (which ends the turn), ending the turn with an empty hand, or
// asking to take back their last play or discard, which the other players then answer. legalActions is
// the default: the types of these moves.

// The commands that play a card onto a build pile: one for each way a ± or ×÷ can go, else just one.
const playCommands = (state, playerId, { cardId, pileNumber }) => {
    const command = { type: 'playCard', playerId, cardId, buildPile: pileNumber };
    const choices = choicesOf(state.cards.get(cardId).definition);
    if (choices === null) {
        return [command];
    }
    return choices.map(operation => ({ ...command, operation }));
};

// Each playable card onto each pile it fits. The card's source is where it is now: the
// hand, the stock pile or a discard pile.
const playMoves = (state, playerId) => {
    const moves = [];
    for (const play of possiblePlays(state, playerId)) {
        const source = { zoneId: play.zoneId, cardId: play.cardId };
        if (play.action) {
            moves.push(makeMove({
                command: { type: play.action, playerId, cardId: play.cardId },
                label: 'Swap',
                source,
                targets: [{ zoneId: 'action' }],
            }));
            continue;
        }
        for (const command of playCommands(state, playerId, play)) {
            moves.push(makeMove({
                command,
                label: 'Play',
                source,
                targets: [{ zoneId: buildPileZoneId(play.pileNumber) }],
            }));
        }
    }
    return moves;
};

// Each hand card onto each of the player's discard piles.
const discardMoves = (state, playerId) => {
    const handId = handZoneId(playerId);
    const moves = [];
    for (const cardId of state.zones.cardsIn(handId)) {
        for (let discardPile = 1; discardPile <= state.settings.discardPiles; discardPile += 1) {
            moves.push(makeMove({
                command: { type: 'discard', playerId, cardId, discardPile },
                label: 'Discard',
                source: { zoneId: handId, cardId },
                targets: [{ zoneId: discardPileZoneId(playerId, discardPile) }],
            }));
        }
    }
    return moves;
};

// The two answers to an open request, for a player it still waits for (see undo.js).
const answerUndoMoves = (state, playerId) => {
    if (!playersToAnswer(state).includes(playerId)) {
        return [];
    }
    const command = { type: 'answerUndo', playerId, cardId: lastPlay(state).cardId };
    return [
        makeMove({ command: { ...command, approve: true }, label: 'Approve' }),
        makeMove({ command: { ...command, approve: false }, label: 'Decline' }),
    ];
};

// The moves of the player on turn. While a Swap is open they can only finish it. A turn ends with a
// discard, or with endTurn only when the hand is empty.
const turnMoves = (state, playerId) => {
    if (state.turn.swapCardId !== null) {
        return [makeMove({
            command: { type: 'finishSwap', playerId, swapCardId: state.turn.swapCardId, cardIds: [] },
            label: 'Redraw',
            picks: [swapChoices(state, playerId)],
        })];
    }

    const moves = playMoves(state, playerId);
    if (isHandEmpty(state, playerId)) {
        moves.push(makeMove({ command: { type: 'endTurn', playerId }, label: 'End turn' }));
    } else {
        moves.push(...discardMoves(state, playerId));
    }
    return moves;
};

const askUndoMoves = (state, playerId) => {
    const canAsk = lastPlay(state)?.playerId === playerId && state.turn.undoRequest === null;
    if (!canAsk) {
        return [];
    }
    return [makeMove({ command: { type: 'askUndo', playerId }, label: 'Undo' })];
};

// [] when the match is over. When it isn't the player's turn, all they can do is ask for their discard
// back, or answer another player's request.
const legalMoves = (state, playerId) => {
    if (isGameOver(state)) {
        return [];
    }

    const isOnTurn = state.turn.playerId === playerId;
    return [
        ...(isOnTurn ? turnMoves(state, playerId) : []),
        ...askUndoMoves(state, playerId),
        ...answerUndoMoves(state, playerId),
    ];
};

export { legalMoves };
