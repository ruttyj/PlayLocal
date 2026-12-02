// Picks: a move's command field the player still chooses cards for (core-contract "Picks"):
// { field, kind: 'cards', options, min, max, minValue? }. The command already holds the game's
// suggestion, which the sheet starts from (C2: pre-select payment cards).
//
// checkPick mirrors the server's rules so the sheet can say what is wrong before sending; the
// server still decides. minValue (PlayDeal's payment) means: the picked cards total at least
// minValue, or are worth as much as every option together; and no picked card is spare, i.e.
// the others already cover minValue without the smallest one.

/** The pick's starting choice: the card ids the suggested command holds. */
export function suggestedPicks(move, pick) {
    const suggestion = move.command[pick.field];
    if (!Array.isArray(suggestion)) {
        return [];
    }
    return [...suggestion];
}

/**
 * The choice after tapping a card: taking it out, adding it, or (for a pick of one) swapping it
 * in. A full choice of several stays as it is.
 */
export function togglePick(picked, cardId, max) {
    if (picked.includes(cardId)) {
        return picked.filter((id) => id !== cardId);
    }
    if (picked.length < max) {
        return [...picked, cardId];
    }
    if (max === 1) {
        return [cardId];
    }
    return picked;
}

function totalOf(cardIds, valueOf) {
    let total = 0;
    for (const cardId of cardIds) {
        total += valueOf(cardId);
    }
    return total;
}

function smallestOf(cardIds, valueOf) {
    let smallest = Infinity;
    for (const cardId of cardIds) {
        smallest = Math.min(smallest, valueOf(cardId));
    }
    return smallest;
}

// The minValue rule; null when the choice meets it, else the reason it doesn't.
function minValueProblem(pick, picked, valueOf) {
    const total = totalOf(picked, valueOf);
    const everythingTotal = totalOf(pick.options, valueOf);
    const paysInFull = total >= pick.minValue;
    const paysEverything = total === everythingTotal;
    if (!paysInFull && !paysEverything) {
        return `${pick.minValue - total} more to go`;
    }

    const coveredWithoutSmallest = total - smallestOf(picked, valueOf) >= pick.minValue;
    if (paysInFull && picked.length > 0 && coveredWithoutSmallest) {
        return 'One card is spare: the others already cover it';
    }
    return null;
}

/**
 * Whether the picked cards are a choice the move accepts.
 * valueOf(cardId) -> the card's value (only needed for minValue picks).
 * Returns { ok, problem, total }: problem is a short sentence when ok is false.
 */
export function checkPick(pick, picked, valueOf = () => 0) {
    const total = totalOf(picked, valueOf);
    if (picked.length < pick.min) {
        const missing = pick.min - picked.length;
        return { ok: false, problem: `Pick ${missing} more`, total };
    }
    if (picked.length > pick.max) {
        return { ok: false, problem: `Pick at most ${pick.max}`, total };
    }
    if (pick.minValue !== undefined) {
        const problem = minValueProblem(pick, picked, valueOf);
        if (problem) {
            return { ok: false, problem, total };
        }
    }
    return { ok: true, problem: null, total };
}

/** The move's command with the picked cards in the pick's field. */
export function commandWithPicks(move, pick, picked) {
    return { ...move.command, [pick.field]: [...picked] };
}
