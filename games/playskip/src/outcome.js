import { stockZoneId } from './table.js';

// How the match ended, or null while it is on: { winners: [playerId], scores }.
// scores is each player's count of cards left in their stock pile (fewer is better).
//
// The first player to empty their stock pile wins. A blocked match (see turns.js) is won by
// whoever has the fewest stock cards left, shared on a tie.

const stockCounts = (state) => {
    const counts = {};
    for (const playerId of state.players) {
        counts[playerId] = state.zones.count(stockZoneId(playerId));
    }
    return counts;
};

const playersWithFewest = (state, counts) => {
    const fewest = Math.min(...Object.values(counts));
    const playerIds = [];
    for (const playerId of state.players) {
        if (counts[playerId] === fewest) {
            playerIds.push(playerId);
        }
    }
    return playerIds;
};

const outcome = (state) => {
    if (state.winnerId !== null) {
        return { winners: [state.winnerId], scores: stockCounts(state) };
    }
    if (state.isBlocked) {
        const counts = stockCounts(state);
        return { winners: playersWithFewest(state, counts), scores: counts };
    }
    return null;
};

export { outcome };
