// PlayCount through its table: select a card (hand, stock top or a discard top), then tap the
// build pile or discard pile it goes to; End turn when the hand is empty.
import { handCard, selectCard, targetIn } from '../taps.js';

// Emptying the stock wins, so stock cards go first, then discard tops (they free up the
// piles), then hand cards.
const SOURCE_PRIORITY = ['stock:', 'discard:', 'hand:'];

function sourceRank(move) {
    const zoneId = move.source.zoneId;
    const rank = SOURCE_PRIORITY.findIndex((prefix) => zoneId.startsWith(prefix));
    return rank === -1 ? SOURCE_PRIORITY.length : rank;
}

/** The move to make: the best play onto a build pile, else a discard, else End turn. */
export function chooseMove(moves) {
    const plays = moves.filter((move) => move.command.type === 'playCard');
    if (plays.length > 0) {
        const sorted = [...plays].sort((first, second) => sourceRank(first) - sourceRank(second));
        return sorted[0];
    }

    const discard = moves.find((move) => move.command.type === 'discard');
    if (discard) {
        return discard;
    }
    return moves.find((move) => move.command.type === 'endTurn');
}

async function sourceCard(player, source) {
    const { page, match } = player;
    if (source.zoneId.startsWith('hand:')) {
        const hand = match.view.zones[source.zoneId].cards;
        const index = hand.findIndex((card) => card.id === source.cardId);
        return handCard(page, source.zoneId, index, hand.length);
    }
    return page.locator(`[data-zone-id="${source.zoneId}"] [data-card-id="${source.cardId}"]`);
}

/** Makes one move for `player` by tapping; returns the move. */
export async function playOneMove(player) {
    const move = chooseMove(player.legalMoves);
    if (move.command.type === 'endTurn') {
        await player.tapButton('End turn');
        return move;
    }

    await selectCard(await sourceCard(player, move.source));
    await targetIn(player.page, move.targets[0].zoneId).tap();
    return move;
}
