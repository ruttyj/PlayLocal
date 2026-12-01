import { makeMove } from '@play/core';
import { lineZoneId } from './table.js';
import { ChoiceKind, openChoice } from './choices.js';
import { Phase, phases } from './phases.js';

// Every move the player may make now (the definition's legalMoves). PlayFlip has no card to
// select on a turn: the turn player hits or stays (buttons). A choice is answered by tapping
// one of the players offered; its card is the move's source. legalActions is the default:
// the types of these moves.

const CHOICE_LABELS = {
    [ChoiceKind.LOCK_IN]: 'Lock in',
    [ChoiceKind.TRIPLE_DRAW]: 'Triple draw',
    [ChoiceKind.GIVE_LIFELINE]: 'Give Lifeline',
};

const turnMoves = (playerId) => {
    return [
        makeMove({ command: { type: 'hit', playerId }, label: 'Hit' }),
        makeMove({ command: { type: 'stay', playerId }, label: 'Stay' }),
    ];
};

// One move per player the chooser may pick, aimed at that player's line.
const choiceMoves = (state, request) => {
    const { cardId, options } = request.payload;
    const source = { zoneId: state.zones.whereIs(cardId), cardId };

    const moves = [];
    for (const targetPlayerId of options) {
        moves.push(makeMove({
            command: { type: 'chooseTarget', playerId: request.targetId, requestId: request.id, targetPlayerId },
            label: CHOICE_LABELS[request.kind],
            source,
            targets: [{ playerId: targetPlayerId, zoneId: lineZoneId(targetPlayerId) }],
            requestId: request.id,
        }));
    }
    return moves;
};

// [] for anyone the match isn't waiting on, and once it is over.
const legalMoves = (state, playerId) => {
    const phase = phases.current(state);
    if (phase === Phase.TURN && state.round.turnPlayerId === playerId) {
        return turnMoves(playerId);
    }

    const choice = openChoice(state);
    if (phase === Phase.CHOOSING && choice.targetId === playerId) {
        return choiceMoves(state, choice);
    }
    return [];
};

export { legalMoves };
