const { Event } = require('../protocol/events');

// Events go through the same filter as views (E2). Card ids are handed out in deck-list order,
// so an id gives its card away: a hidden card's id must never reach a client, not even in an
// event.

// A zone the viewer can't see into: the deck, and other players' hands.
const isHiddenFrom = (zoneId, viewerId) => {
    if (zoneId === 'deck') {
        return true;
    }

    const [kind, ownerId] = zoneId.split(':');
    const isSomeoneElsesHand = kind === 'hand' && Number(ownerId) !== viewerId;
    return isSomeoneElsesHand;
};

// A card moving between two places the viewer can't see is sent without its id. A card that
// leaves a hidden zone for a visible one is revealed (a "No" played from a hand), and one the
// viewer draws is shown to them. from is null when a card is first put into the deck.
const redactCardMoved = (event, viewerId) => {
    const fromIsHidden = event.from === null || isHiddenFrom(event.from, viewerId);
    const toIsHidden = isHiddenFrom(event.to, viewerId);
    if (fromIsHidden && toIsHidden) {
        return { ...event, cardId: null };
    }
    return event;
};

// The events of one dispatch result as viewerId may see them. Returns a new list and leaves
// the original events alone, so the same result can be redacted for every player.
const redactEvents = (events, viewerId) => {
    const redacted = [];
    for (const event of events) {
        if (event.type === Event.CARD_MOVED) {
            redacted.push(redactCardMoved(event, viewerId));
        } else {
            redacted.push(event);
        }
    }
    return redacted;
};

module.exports = {
    isHiddenFrom,
    redactCardMoved,
    redactEvents,
};
