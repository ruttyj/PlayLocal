// The pure half of useZoneTransitions (F1): which card flies from where to where for a batch of
// core events. Kept free of React and the DOM so it can be tested with plain rectangles.
//
// board: { anchors, perPlayerKinds }
//   anchors        { zoneId: rect } for every zone drawn on this screen, plus 'seat:<playerId>'
//                  rects and any 'card:<cardId>' slots; a rect is { left, top, width, height }
//                  in viewport pixels
//   perPlayerKinds a Set of zone kinds that belong to a player ('hand', 'bank', ...)
// preset: { duration, stagger } in ms (MOTION_PRESETS)
//
// Returns one flight per cardMoved event that has a start and an end on this screen:
//   { key, cardId, faceUp, from, to, fromZoneId, toZoneId, delay, duration }
// where from / to are rects and fromZoneId / toZoneId the event's zone ids.

/** The anchor id of one card's own slot on the table: a flight for that card lands there. */
export function cardAnchorId(cardId) {
    return `card:${cardId}`;
}

/**
 * The player a zone belongs to, or null for a shared zone.
 * 'hand:2' -> 2, 'discard:2:1' -> 2, 'build:1' -> null (build is shared; the 1 is a pile number).
 * Player ids stay strings unless they are whole numbers (seats), which come back as numbers.
 */
export function ownerOf(zoneId, perPlayerKinds) {
    if (typeof zoneId !== 'string') {
        return null;
    }

    const [kind, owner] = zoneId.split(':');
    if (!perPlayerKinds.has(kind) || owner === undefined) {
        return null;
    }
    if (/^\d+$/.test(owner)) {
        return Number(owner);
    }
    return owner;
}

// A zone that isn't drawn here (another player's hand) flies to or from that player's seat.
function anchorFor(zoneId, board) {
    if (zoneId === null || zoneId === undefined) {
        return null;
    }
    if (board.anchors[zoneId]) {
        return board.anchors[zoneId];
    }

    const owner = ownerOf(zoneId, board.perPlayerKinds);
    if (owner === null) {
        return null;
    }
    return board.anchors[`seat:${owner}`] ?? null;
}

// A card whose own slot is drawn (the table registered 'card:<id>') lands in that slot rather
// than the middle of its zone.
function destinationFor(event, board) {
    const hasCard = event.cardId !== null && event.cardId !== undefined;
    const slot = hasCard ? board.anchors[cardAnchorId(event.cardId)] : undefined;
    if (slot) {
        return slot;
    }
    return anchorFor(event.to, board);
}

function flightFor(event, board, preset, index) {
    const from = anchorFor(event.from, board);
    const to = destinationFor(event, board);
    if (!from || !to) {
        return null;
    }

    // Redacted moves (between places this viewer can't see) carry cardId null: fly a back.
    const hasCard = event.cardId !== null && event.cardId !== undefined;
    return {
        key: `${index}:${event.cardId ?? 'hidden'}:${event.from}->${event.to}`,
        cardId: hasCard ? event.cardId : null,
        faceUp: hasCard,
        from,
        to,
        fromZoneId: event.from,
        toZoneId: event.to,
        delay: index * preset.stagger,
        duration: preset.duration,
    };
}

export function planFlights(events, board, preset) {
    const flights = [];
    for (const event of events ?? []) {
        if (event.type !== 'cardMoved') {
            continue;
        }

        const flight = flightFor(event, board, preset, flights.length);
        if (flight) {
            flights.push(flight);
        }
    }
    return flights;
}
