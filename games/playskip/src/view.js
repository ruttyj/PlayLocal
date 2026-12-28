import { BUILD_PILE_COUNT, zoneLayout } from './table.js';
import { buildPileValue } from './rules.js';
import { phases } from './turns.js';
import { outcome } from './outcome.js';
import { viewUndoRequest } from './undo.js';

// What one player may see, as fresh plain JSON. Who sees which cards comes from the zone
// layout: everyone sees the build piles, every discard pile and the top of every stock pile;
// only the owner sees a hand; the deck shows only its count.
//
//   {
//     viewerId, players,                    players in turn order
//     zones: { zoneId: zoneView },          see ZoneLayout.viewZone
//     buildPiles: [{ buildPile, value, needs }],   value 0 = empty; needs = the next number
//     turn: { playerId, phase },
//     undoRequest,                          null, or the last play a player asks to take back:
//                                           { playerId, card: { id, key }, buildPile, approvedBy, waitingFor },
//                                           with discardPile instead of buildPile for a discard
//     outcome,                              null while the match is on
//     settings: { handSize, discardPiles }, what the host chose
//     definitions,                          the card definitions, by key
//   }

const viewBuildPiles = (state) => {
    const buildPiles = [];
    for (let buildPile = 1; buildPile <= BUILD_PILE_COUNT; buildPile += 1) {
        const value = buildPileValue(state, buildPile);
        buildPiles.push({ buildPile, value, needs: value + 1 });
    }
    return buildPiles;
};

const view = (state, viewerId) => {
    return {
        viewerId,
        players: [...state.players],
        zones: zoneLayout.viewFor(state, viewerId),
        buildPiles: viewBuildPiles(state),
        turn: { playerId: state.turn.playerId, phase: phases.current(state) },
        undoRequest: viewUndoRequest(state),
        outcome: outcome(state),
        settings: { ...state.settings },
        definitions: state.cards.definitionsInPlay(),
    };
};

export { view };
