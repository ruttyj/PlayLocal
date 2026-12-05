import { phases } from '../turns.js';
import { isTurnOwner, handIsEmpty } from '../guards.js';

// command: { type: 'endTurn', playerId }
// Ends the turn without discarding. Only for a player whose hand is empty because the deck
// ran out: anyone holding a card must discard one instead.
const endTurnAction = {
    type: 'endTurn',
    guards: [isTurnOwner, phases.guard, handIsEmpty],
    apply(state) {
        state.turn.isOver = true;
    },
};

export { endTurnAction };
