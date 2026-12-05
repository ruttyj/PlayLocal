// The words and effects for a playback step's headline (its moment): the banner text, which line
// reacts and how, and whether it is a full-screen moment (F1's cinematic preset: your own bust,
// anyone's Lucky Seven). Pure, so the wording is tested.
//
// describeStep(step, context) -> null | {
//   text        the banner line
//   tone        'bad' | 'ok' | 'lock' | 'lucky' | 'life' | 'turn' | 'idle'
//   action?     an action id whose glyph leads the banner ('lockIn', 'tripleDraw', 'lifeline')
//   cardKey?    a card to show in the banner
//   line?       { playerId, effect: 'bust' | 'lucky' | 'lock' | 'life' }
//   cinema?     'bust' | 'lucky'
// }
// context: { nameOf(playerId) -> 'Mia' or 'You', viewerId, cardKeys (Map), definitions, luckySevenBonus }

function numberName(cardId, { cardKeys, definitions }) {
    const definition = definitions?.[cardKeys?.get(cardId)];
    if (definition?.kind === 'number') {
        return `a ${definition.number}`;
    }
    return 'a repeat';
}

function bustMoment(event, context) {
    const isMe = event.playerId === context.viewerId;
    const subject = isMe ? 'You' : context.nameOf(event.playerId);
    return {
        text: `${subject} busted on ${numberName(event.cardId, context)}`,
        tone: 'bad',
        cardKey: context.cardKeys?.get(event.cardId),
        line: { playerId: event.playerId, effect: 'bust' },
        cinema: isMe ? 'bust' : undefined,
    };
}

function luckyMoment(event, context) {
    const subject = event.playerId === context.viewerId ? 'You' : context.nameOf(event.playerId);
    let text = `Lucky Seven! ${subject} collected seven numbers`;
    if (context.luckySevenBonus > 0) {
        text = `Lucky Seven! ${subject} +${context.luckySevenBonus}`;
    }
    return { text, tone: 'lucky', line: { playerId: event.playerId, effect: 'lucky' }, cinema: 'lucky' };
}

// Who played the card and who it hit, as banner words. A player who picked themselves has no
// separate target ('Raf locked in' rather than 'Raf locked in Raf').
function byAndTarget(event, context) {
    const by = event.byPlayerId === context.viewerId ? 'You' : context.nameOf(event.byPlayerId);
    if (event.playerId === event.byPlayerId) {
        return { by, target: null };
    }
    const target = event.playerId === context.viewerId ? 'you' : context.nameOf(event.playerId);
    return { by, target };
}

function lockInMoment(event, context) {
    const { by, target } = byAndTarget(event, context);
    let text = `${by} locked in`;
    if (target) {
        text = `${by} locked in ${target}`;
    }
    return { text, tone: 'lock', action: 'lockIn', line: { playerId: event.playerId, effect: 'lock' } };
}

function tripleDrawMoment(event, context) {
    const { by, target } = byAndTarget(event, context);
    let text = `${by} took a Triple Draw`;
    if (target) {
        text = `${by} gave ${target} a Triple Draw`;
    }
    return { text, tone: 'turn', action: 'tripleDraw', line: { playerId: event.playerId, effect: 'lock' } };
}

function lifelineUsedMoment(event, context) {
    const subject = event.playerId === context.viewerId ? 'you' : context.nameOf(event.playerId);
    return {
        text: `Lifeline saved ${subject} from ${numberName(event.cardId, context)}`,
        tone: 'life',
        action: 'lifeline',
        line: { playerId: event.playerId, effect: 'life' },
    };
}

function lifelineGivenMoment(event, context) {
    const from = event.fromPlayerId === context.viewerId ? 'You' : context.nameOf(event.fromPlayerId);
    const to = event.toPlayerId === context.viewerId ? 'you' : context.nameOf(event.toPlayerId);
    return { text: `${from} passed a Lifeline to ${to}`, tone: 'life', action: 'lifeline', line: { playerId: event.toPlayerId, effect: 'life' } };
}

function stayedMoment(event, context) {
    const subject = event.playerId === context.viewerId ? 'You' : context.nameOf(event.playerId);
    return { text: `${subject} banked`, tone: 'ok' };
}

const DESCRIBE_BY_TYPE = {
    playerBusted: bustMoment,
    luckySeven: luckyMoment,
    playerLockedIn: lockInMoment,
    tripleDrawStarted: tripleDrawMoment,
    lifelineUsed: lifelineUsedMoment,
    lifelineGiven: lifelineGivenMoment,
    playerStayed: stayedMoment,
    lifelineDiscarded: () => ({ text: 'Spare Lifeline discarded: nobody could take it', tone: 'life', action: 'lifeline' }),
    discardReshuffled: () => ({ text: 'Discard pile shuffled into the deck', tone: 'idle' }),
    deckExhausted: () => ({ text: 'Every card is out: the round ends', tone: 'idle' }),
};

function tripleDrawProgress(step, context) {
    const { playerId, index, of } = step.tripleDraw;
    const subject = playerId === context.viewerId ? 'You' : context.nameOf(playerId);
    return { text: `Triple Draw · ${subject} · card ${index} of ${of}`, tone: 'turn', action: 'tripleDraw' };
}

// What the drawn card did to the line that drew it: 'bust', 'lucky' or null for nothing special.
function drawOutcome(step, playerId) {
    const type = step.moment?.type;
    const isDrawersMoment = step.moment?.playerId === playerId;
    if (type === 'playerBusted' && isDrawersMoment) {
        return 'bust';
    }
    if (type === 'luckySeven' && isDrawersMoment) {
        return 'lucky';
    }
    return null;
}

function drawCaption(outcome, subject, luckySevenBonus) {
    if (outcome === 'bust') {
        return `${subject} busted!`;
    }
    if (outcome === 'lucky' && luckySevenBonus > 0) {
        return `Lucky Seven! +${luckySevenBonus}`;
    }
    if (outcome === 'lucky') {
        return 'Lucky Seven!';
    }
    return `${subject} drew`;
}

/**
 * The card a draw beat shows big in the middle of the table, or null. Only for draws in play
 * (not the deal); a card the client can't name has nothing to show. Returns {
 *   cardId, cardKey
 *   outcome   'bust' | 'lucky' | null: the effect the card plays
 *   caption   'You drew', 'Mia busted!', 'Lucky Seven! +15'
 * }
 */
export function describeDraw(step, context) {
    if (step?.kind !== 'draw') {
        return null;
    }

    const cardId = step.arrivingCardIds[0];
    const cardKey = context.cardKeys?.get(cardId);
    if (!cardKey) {
        return null;
    }

    const drawEvent = step.events.find((event) => event.cardId === cardId);
    const playerId = Number(drawEvent.to.slice('line:'.length));
    const subject = playerId === context.viewerId ? 'You' : context.nameOf(playerId);
    const outcome = drawOutcome(step, playerId);
    return { cardId, cardKey, outcome, caption: drawCaption(outcome, subject, context.luckySevenBonus) };
}

export function describeStep(step, context) {
    if (!step) {
        return null;
    }
    const describe = step.moment ? DESCRIBE_BY_TYPE[step.moment.type] : null;
    if (describe) {
        return describe(step.moment, context);
    }
    if (step.tripleDraw) {
        return tripleDrawProgress(step, context);
    }
    return null;
}
