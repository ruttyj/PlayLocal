import { phases } from '../turns.js';
import { isYesOrNo, isUndoOpen, isStillToAnswer } from '../guards.js';
import { playersToAnswer, undoLastPlay, forgetPlays } from '../undo.js';

// command: { type: 'answerUndo', playerId, cardId, approve }
// Another player's answer to the open request (see undo.js); cardId is the card it asks about. The
// last approval undoes the play, and one "no" ends the request.
const answerUndoAction = {
    type: 'answerUndo',
    guards: [phases.guard, isYesOrNo, isUndoOpen, isStillToAnswer],
    apply(state, command, events) {
        const { playerId, approve } = command;
        const { undoRequest } = state.turn;
        events.emit('undoAnswered', { playerId, approve });

        if (!approve) {
            state.turn.undoRequest = null;
            forgetPlays(state);
            return;
        }

        undoRequest.approvedBy.push(playerId);
        if (playersToAnswer(state).length === 0) {
            undoLastPlay(state, events);
        }
    },
};

export { answerUndoAction };
