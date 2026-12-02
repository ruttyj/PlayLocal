// What the PlayFlip table shows, worked out from the server's view, its events and the legal
// moves. Pure functions (no React), so each rule the table draws by is tested on its own.
//
// The view (games/playflip/src/view.js):
//   { viewerId, phase, zones: { deck: { count }, discard: { count, cards }, 'line:<id>': { count, cards } },
//     round: { number, dealerId, turnPlayerId, luckySevenBy },
//     players: [{ playerId, status, total, roundScore, numberCount, hasLifeline }] in seat order,
//     choice: null | { kind, chooserId, cardId, requestId?, options? },
//     lastRound, winners, options: { targetScore, luckySevenBonus }, definitions }
// Player ids in the game are seat numbers.

export const PlayerStatus = Object.freeze({
    ACTIVE: 'active',
    STAYED: 'stayed',
    LOCKED_IN: 'lockedIn',
    BUSTED: 'busted',
});

export const LUCKY_SEVEN_COUNT = 7;

export function lineZoneId(playerId) {
    return `line:${playerId}`;
}

/** The cards in front of a player, [{ id, key }], oldest first ([] when the view has none). */
export function lineCardsOf(view, playerId) {
    return view?.zones?.[lineZoneId(playerId)]?.cards ?? [];
}

// --- Card keys ----------------------------------------------------------------------

/**
 * Adds every card id -> key the view shows (lines and discard) to `cardKeys` (a Map) and returns
 * it. Events name cards by id only; this is how a card that has already left the table (swept to
 * the discard pile at the end of a round) is still drawn in the round summary.
 */
export function collectCardKeys(view, cardKeys = new Map()) {
    for (const zone of Object.values(view?.zones ?? {})) {
        for (const card of zone.cards ?? []) {
            cardKeys.set(card.id, card.key);
        }
    }
    return cardKeys;
}

// --- Ordering a line ----------------------------------------------------------------

// Numbers first (low to high, so a repeat sits next to its twin), then modifiers, then the
// Lifeline, then any Lock In or Triple Draw still lying there.
function sortRank(definition) {
    if (!definition) {
        return [9, 0];
    }
    if (definition.kind === 'number') {
        return [0, definition.number];
    }
    if (definition.kind === 'modifier') {
        const value = definition.multiplier ? 100 : definition.bonus;
        return [1, value];
    }
    if (definition.action === 'lifeline') {
        return [2, 0];
    }
    return [3, 0];
}

/** A sorted copy of a line's cards for drawing: [{ id, key }]. */
export function orderLine(cards, definitions) {
    const ranked = cards.map((card) => ({ card, rank: sortRank(definitions?.[card.key]) }));
    ranked.sort((a, b) => {
        if (a.rank[0] !== b.rank[0]) {
            return a.rank[0] - b.rank[0];
        }
        if (a.rank[1] !== b.rank[1]) {
            return a.rank[1] - b.rank[1];
        }
        return a.card.id - b.card.id;
    });
    return ranked.map((entry) => entry.card);
}

function numberOf(card, definitions) {
    const definition = definitions?.[card.key];
    if (definition?.kind !== 'number') {
        return null;
    }
    return definition.number;
}

/** The ids of the number cards whose number appears more than once (a bust's pair). */
export function repeatedNumberIds(cards, definitions) {
    const idsByNumber = new Map();
    for (const card of cards) {
        const number = numberOf(card, definitions);
        if (number === null) {
            continue;
        }
        if (!idsByNumber.has(number)) {
            idsByNumber.set(number, []);
        }
        idsByNumber.get(number).push(card.id);
    }

    const repeated = new Set();
    for (const ids of idsByNumber.values()) {
        if (ids.length > 1) {
            for (const id of ids) {
                repeated.add(id);
            }
        }
    }
    return repeated;
}

// --- Bust risk ------------------------------------------------------------------------

/**
 * How many copies of `number` the deck list has: N copies of each number N, and one 0. This is
 * the published deck (games/playflip/src/cards.js); the view doesn't carry the deck list.
 */
export function copiesOfNumber(number) {
    return Math.max(number, 1);
}

function countVisibleNumbers(view) {
    const counts = new Map();
    for (const zone of Object.values(view.zones ?? {})) {
        for (const card of zone.cards ?? []) {
            const number = numberOf(card, view.definitions);
            if (number !== null) {
                counts.set(number, (counts.get(number) ?? 0) + 1);
            }
        }
    }
    return counts;
}

function countNumbersIn(cards, numbers, definitions) {
    let count = 0;
    for (const card of cards) {
        if (numbers.has(numberOf(card, definitions))) {
            count += 1;
        }
    }
    return count;
}

/**
 * The chance the player's next card is a repeat, from public information only: every card is
 * face up except the deck, so the deck holds every copy not seen in a line or the discard pile.
 * When the deck is empty the next draw shuffles the discard pile in, so that is the pool.
 * Returns null for a player who isn't taking cards, else
 *   { bustCards, poolCount, chance (0..1), hasLifeline }
 */
export function bustRisk(view, playerId) {
    const player = view?.players?.find((candidate) => candidate.playerId === playerId);
    if (!player || player.status !== PlayerStatus.ACTIVE) {
        return null;
    }

    const myNumbers = new Set();
    for (const card of lineCardsOf(view, playerId)) {
        const number = numberOf(card, view.definitions);
        if (number !== null) {
            myNumbers.add(number);
        }
    }

    const deckCount = view.zones?.deck?.count ?? 0;
    let poolCount = deckCount;
    let bustCards = 0;
    if (deckCount > 0) {
        const visible = countVisibleNumbers(view);
        for (const number of myNumbers) {
            bustCards += Math.max(0, copiesOfNumber(number) - (visible.get(number) ?? 0));
        }
    } else {
        const discard = view.zones?.discard?.cards ?? [];
        poolCount = discard.length;
        bustCards = countNumbersIn(discard, myNumbers, view.definitions);
    }

    const chance = poolCount > 0 ? bustCards / poolCount : 0;
    return { bustCards, poolCount, chance, hasLifeline: player.hasLifeline };
}

// --- Seats --------------------------------------------------------------------------

/**
 * The other players' ids in turn order, starting with the one after `me` (a viewer who isn't
 * seated sees everyone in seat order).
 */
export function opponentOrder(viewPlayers, me) {
    const ids = viewPlayers.map((player) => player.playerId);
    const myIndex = ids.indexOf(me);
    if (myIndex === -1) {
        return ids;
    }
    return [...ids.slice(myIndex + 1), ...ids.slice(0, myIndex)];
}

// --- Status -------------------------------------------------------------------------

/**
 * The chip on a player's line: { key, label, tone } where tone is one of 'bad', 'ok', 'lock',
 * 'lucky', 'turn', 'idle'. `viewPlayer` is from view.players; `isMe` words it for the viewer.
 */
export function lineStatus(viewPlayer, view, isMe) {
    const { playerId, status } = viewPlayer;
    // 'luckySeven' is the playback's status for a Lucky Seven still being played back.
    if (view.round?.luckySevenBy === playerId || status === 'luckySeven') {
        return { key: 'lucky', label: 'Lucky 7', tone: 'lucky' };
    }
    if (status === PlayerStatus.BUSTED) {
        return { key: 'busted', label: 'Bust', tone: 'bad' };
    }
    if (status === PlayerStatus.STAYED) {
        return { key: 'stayed', label: 'Banked', tone: 'ok' };
    }
    if (status === PlayerStatus.LOCKED_IN) {
        return { key: 'lockedIn', label: 'Locked in', tone: 'lock' };
    }
    if (view.choice?.chooserId === playerId) {
        return { key: 'choosing', label: 'Choosing', tone: 'turn' };
    }
    if (view.round?.turnPlayerId === playerId && view.phase === 'turn') {
        return { key: 'turn', label: isMe ? 'Your turn' : 'Their turn', tone: 'turn' };
    }
    return { key: 'active', label: 'In', tone: 'idle' };
}

/** Whose move the match waits on (the chooser while a choice is open), or null once it's over. */
export function waitingOn(view) {
    if (!view || view.winners || view.phase === null) {
        return null;
    }
    if (view.choice) {
        return view.choice.chooserId;
    }
    return view.round?.turnPlayerId ?? null;
}

// --- Moves --------------------------------------------------------------------------

/**
 * The table's controls from legalMoves (never invented here):
 *   { hit, stay, choice } where hit / stay are moves or null, and choice is null or
 *   { label, cardId, targets: [{ playerId, move }] } for an open Lock In / Triple Draw / Lifeline
 *   choice (one move per player that may be picked).
 */
export function controlsFrom(legalMoves) {
    const controls = { hit: null, stay: null, choice: null };
    for (const move of legalMoves ?? []) {
        const type = move.command?.type;
        if (type === 'hit') {
            controls.hit = move;
        } else if (type === 'stay') {
            controls.stay = move;
        } else if (type === 'chooseTarget') {
            addChoiceTarget(controls, move);
        }
    }
    return controls;
}

function addChoiceTarget(controls, move) {
    if (!controls.choice) {
        controls.choice = { label: move.label ?? 'Choose', cardId: move.source?.cardId ?? null, targets: [] };
    }
    const playerId = move.targets?.[0]?.playerId ?? move.command.targetPlayerId;
    controls.choice.targets.push({ playerId, move });
}

/**
 * A legal move's command as the server takes it over the wire. legalMoves commands are complete,
 * playerId included (core-contract.md), but the protocol refuses a command that carries one (the
 * server sets it from the seat), so it is left out.
 */
export function wireCommand(command) {
    const { playerId, ...fields } = command;
    return fields;
}

// What each choice does to the player picked, for the prompt under the chooser's thumb.
const CHOICE_EFFECTS = {
    lockIn: 'banks their points and stops for the round',
    tripleDraw: 'must take the next three cards',
    giveLifeline: 'gets your spare Lifeline',
};

const CHOICE_NAMES = {
    lockIn: 'Lock In',
    tripleDraw: 'Triple Draw',
    giveLifeline: 'Lifeline',
};

/** 'Lock In', 'Triple Draw' or 'Lifeline' for a choice kind. */
export function choiceName(kind) {
    return CHOICE_NAMES[kind] ?? 'Choice';
}

/** The line explaining what the picked player gets: 'banks their points and stops for the round'. */
export function choiceEffect(kind) {
    return CHOICE_EFFECTS[kind] ?? '';
}

// --- Round summary ------------------------------------------------------------------

function findLastIndex(events, type) {
    for (let index = events.length - 1; index >= 0; index -= 1) {
        if (events[index].type === type) {
            return index;
        }
    }
    return -1;
}

/**
 * The cards each line held when the round ended: the run of line -> discard moves the game
 * makes just before roundScored ({ playerId: [cardId] }, in the order they lay).
 */
export function finalLinesFrom(events, scoredIndex) {
    let start = scoredIndex;
    while (start > 0 && isSweepMove(events[start - 1])) {
        start -= 1;
    }

    const lines = {};
    for (let index = start; index < scoredIndex; index += 1) {
        const event = events[index];
        const playerId = Number(event.from.slice('line:'.length));
        if (!lines[playerId]) {
            lines[playerId] = [];
        }
        lines[playerId].push(event.cardId);
    }
    return lines;
}

export function isSweepMove(event) {
    return event?.type === 'cardMoved'
        && typeof event.from === 'string'
        && event.from.startsWith('line:')
        && event.to === 'discard';
}

// How each player finished: their status before this batch, then what the batch did to them.
function finalStatuses(events, scoredIndex, previousView) {
    const statuses = {};
    for (const player of previousView?.players ?? []) {
        statuses[player.playerId] = player.status;
    }

    const STATUS_BY_EVENT = {
        playerStayed: PlayerStatus.STAYED,
        playerBusted: PlayerStatus.BUSTED,
        playerLockedIn: PlayerStatus.LOCKED_IN,
    };
    for (let index = 0; index < scoredIndex; index += 1) {
        const event = events[index];
        if (event.type === 'luckySeven') {
            statuses[event.playerId] = 'luckySeven';
        } else if (STATUS_BY_EVENT[event.type]) {
            statuses[event.playerId] = STATUS_BY_EVENT[event.type];
        }
    }
    return statuses;
}

/**
 * The between-rounds scoreboard, from a batch of events with a roundScored in it, or null.
 *   events        the MatchUpdate's events
 *   previousView  the view before this batch (statuses going in), or null
 *   cardKeys      Map of card id -> key (collectCardKeys over this view and earlier ones)
 * Returns { round, targetScore, isMatchOver, winners, rows } with rows best total first:
 *   [{ playerId, score, total, previousTotal, status, cards: [{ id, key }] }]
 */
export function roundSummaryFrom(events, previousView, cardKeys, targetScore) {
    const scoredIndex = findLastIndex(events ?? [], 'roundScored');
    if (scoredIndex === -1) {
        return null;
    }

    const scored = events[scoredIndex];
    const overEvent = events.find((event) => event.type === 'matchOver') ?? null;
    const lines = finalLinesFrom(events, scoredIndex);
    const statuses = finalStatuses(events, scoredIndex, previousView);

    const rows = [];
    for (const [id, score] of Object.entries(scored.scores)) {
        const playerId = Number(id);
        const total = scored.totals[id];
        const cardIds = lines[playerId] ?? [];
        rows.push({
            playerId,
            score,
            total,
            previousTotal: total - score,
            status: statuses[playerId] ?? null,
            cards: cardIds.filter((cardId) => cardKeys.has(cardId)).map((cardId) => ({ id: cardId, key: cardKeys.get(cardId) })),
        });
    }
    rows.sort((a, b) => b.total - a.total || a.playerId - b.playerId);

    return {
        round: scored.round,
        targetScore,
        isMatchOver: overEvent !== null,
        winners: overEvent?.winners ?? [],
        rows,
    };
}

/**
 * The same scoreboard from the view alone (totals and view.lastRound), for when the events that
 * ended the round aren't at hand (the final table after a refresh). Lines are already cleared,
 * so rows have no cards and no status.
 */
export function standingsFromView(view) {
    const lastScores = view.lastRound?.scores ?? {};
    const rows = [];
    for (const player of view.players) {
        const score = lastScores[player.playerId] ?? 0;
        rows.push({ playerId: player.playerId, score, total: player.total, previousTotal: player.total - score, status: null, cards: [] });
    }
    rows.sort((a, b) => b.total - a.total || a.playerId - b.playerId);

    return {
        round: view.lastRound?.number ?? view.round?.number ?? 0,
        targetScore: view.options?.targetScore,
        isMatchOver: Boolean(view.winners),
        winners: view.winners ?? [],
        rows,
    };
}
