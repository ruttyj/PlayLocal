import { makeMove } from '@play/core';
import { DISCARD_PILE_COUNT, buildPileZoneId, handZoneId, discardPileZoneId } from './table.js';
import { possiblePlays, isHandEmpty, isGameOver } from './rules.js';

// Every move the player may make now (the definition's legalMoves), for "select a card, then
// tap where it goes": playing a card onto a build pile it fits, discarding a hand card onto
// one of the player's discard piles (which ends the turn), or ending the turn with an empty
// hand. legalActions is the default: the types of these moves.

// Each playable card onto each build pile it fits. The card's source is where it is now: the
// hand, the stock pile or a discard pile.
const playMoves = (state, playerId) => {
    const moves = [];
    for (const { zoneId, cardId, pileNumber } of possiblePlays(state, playerId)) {
        moves.push(makeMove({
            command: { type: 'playCard', playerId, cardId, buildPile: pileNumber },
            label: 'Play',
            source: { zoneId, cardId },
            targets: [{ zoneId: buildPileZoneId(pileNumber) }],
        }));
    }
    return moves;
};

// Each hand card onto each of the player's discard piles.
const discardMoves = (state, playerId) => {
    const handId = handZoneId(playerId);
    const moves = [];
    for (const cardId of state.zones.cardsIn(handId)) {
        for (let discardPile = 1; discardPile <= DISCARD_PILE_COUNT; discardPile += 1) {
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

// [] when it isn't the player's turn or the match is over. A turn ends with a discard, or with
// endTurn only when the hand is empty.
const legalMoves = (state, playerId) => {
    if (isGameOver(state) || state.turn.playerId !== playerId) {
        return [];
    }

    const moves = playMoves(state, playerId);
    if (isHandEmpty(state, playerId)) {
        moves.push(makeMove({ command: { type: 'endTurn', playerId }, label: 'End turn' }));
    } else {
        moves.push(...discardMoves(state, playerId));
    }
    return moves;
};

export { legalMoves };
