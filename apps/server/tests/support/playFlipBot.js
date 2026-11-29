// A PlayFlip player for server tests, the same strategy as the bot in
// games/playflip/tests/helpers.js but reading only a seat's MatchUpdate: it hits until its
// round score reaches STAY_AT, then stays, and aims a Lock In or Triple Draw at the rival with
// the highest total. Returns null when the seat has nothing to do.

const STAY_AT = 20;

/** The player's entry in view.players. */
function playerEntry(view, playerId) {
    return view.players.find((player) => player.playerId === playerId);
}

/** The best-placed rival among the choice's options, or the first option when there is none. */
function pickTarget(view) {
    const rivals = view.choice.options.filter((playerId) => playerId !== view.viewerId);
    if (rivals.length === 0) {
        return view.choice.options[0];
    }

    let best = rivals[0];
    for (const playerId of rivals) {
        if (playerEntry(view, playerId).total > playerEntry(view, best).total) {
            best = playerId;
        }
    }
    return best;
}

export function nextPlayFlipCommand(update) {
    const { view, legalActions } = update;
    if (legalActions.length === 0) {
        return null;
    }

    if (legalActions.includes('chooseTarget')) {
        return { type: 'chooseTarget', requestId: view.choice.requestId, targetPlayerId: pickTarget(view) };
    }

    const me = playerEntry(view, view.viewerId);
    if (me.roundScore >= STAY_AT) {
        return { type: 'stay' };
    }
    return { type: 'hit' };
}
