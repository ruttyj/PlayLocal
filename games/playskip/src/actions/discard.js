import { discardPileZoneId } from '../table.js';
import { phases } from '../turns.js';
import { isTurnOwner, discardPileExists, cardIsInHand } from '../guards.js';

// command: { type: 'discard', playerId, cardId, discardPile }
// Puts any card from the hand on top of any of the player's own discard piles, which ends the
// turn.
const discardAction = {
    type: 'discard',
    guards: [isTurnOwner, phases.guard, discardPileExists, cardIsInHand],
    apply(state, command, events) {
        const { playerId, cardId, discardPile } = command;
        state.zones.move(cardId, discardPileZoneId(playerId, discardPile), events);
        state.turn.isOver = true;
    },
};

export { discardAction };
