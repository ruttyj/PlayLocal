// The table's words: what a move will do (the confirm bar), what to tap next (the hint), what a
// request asks (the request sheet and banner). `ctx` is { view, cards, nameOf, viewerId }:
// cards is indexCards(view), nameOf(playerId) a display name ('You' for the viewer).
import { cardName, definitionOf, districtName, otherSet } from './cards.js';
import { collectionRent } from './table.js';

// --- Lookups -------------------------------------------------------------------

/**
 * nameOf calls the viewer 'You'; inside a sentence that reads 'you' ('Mia paid you 5'), while a
 * line that starts with it keeps the capital.
 */
export function lowerYouInside(line) {
    return line.replace(/(?<=\S )You\b/g, 'you');
}

function nameOfCard(ctx, cardId) {
    const entry = ctx.cards.get(cardId);
    if (!entry) {
        return 'a card';
    }
    return cardName(ctx.view, entry.card);
}

function findCollection(view, collectionId) {
    for (const player of view.players) {
        const collection = player.collections.find((candidate) => candidate.id === collectionId);
        if (collection) {
            return collection;
        }
    }
    return null;
}

function collectionName(ctx, collectionId) {
    const collection = findCollection(ctx.view, collectionId);
    if (!collection) {
        return 'a district';
    }
    return districtName(ctx.view, collection.set);
}

/** "Mia's", or "your" for the viewer. */
function possessive(ctx, playerId) {
    if (playerId === ctx.viewerId) {
        return 'your';
    }
    return `${ctx.nameOf(playerId)}'s`;
}

// Rent for a move charging it: the district's rent, doubled for each Rent Hike picked.
function rentAmount(ctx, command) {
    const collection = findCollection(ctx.view, command.collectionId);
    if (!collection) {
        return 0;
    }

    let amount = collectionRent(ctx.view, collection);
    for (const cardId of command.augmentCardIds ?? []) {
        const entry = ctx.cards.get(cardId);
        amount *= definitionOf(ctx.view, entry.card).rentAugment?.multiply ?? 1;
    }
    return amount;
}

// --- Moves ---------------------------------------------------------------------

function destination(ctx, command) {
    if (command.collectionId === undefined) {
        return 'a new district';
    }
    return collectionName(ctx, command.collectionId);
}

function describeAction(ctx, command) {
    const definition = definitionOf(ctx.view, ctx.cards.get(command.cardId).card);
    const ability = definition.ability;
    const target = command.targetPlayerId;

    if (ability.name === 'drawCards') {
        return `Draw ${ability.amount} cards`;
    }
    if (ability.name === 'collectValue') {
        if (target === undefined) {
            return `${definition.name}: everyone pays you ${ability.amount}`;
        }
        return `${definition.name}: ${ctx.nameOf(target)} pays you ${ability.amount}`;
    }
    if (ability.name === 'chargeRent') {
        const amount = rentAmount(ctx, command);
        const district = collectionName(ctx, command.collectionId);
        if (target === undefined) {
            return `Everyone pays you ${amount} rent for ${district}`;
        }
        return `${ctx.nameOf(target)} pays you ${amount} rent for ${district}`;
    }
    if (ability.name === 'stealProperty') {
        return `Steal ${nameOfCard(ctx, command.targetCardId)} from ${ctx.nameOf(target)}`;
    }
    if (ability.name === 'swapProperty') {
        return `Swap your ${nameOfCard(ctx, command.offeredCardId)} for ${possessive(ctx, target)} ${nameOfCard(ctx, command.targetCardId)}`;
    }
    if (ability.name === 'stealCollection') {
        return `Take ${possessive(ctx, target)} ${collectionName(ctx, command.targetCollectionId)} set`;
    }
    return `Play ${definition.name}`;
}

/** One line for what the move will do: 'Steal Lantern Row from Mia'. */
export function describeMove(ctx, move) {
    const command = move.command;
    const type = command.type;
    if (type === 'playAction') {
        return describeAction(ctx, command);
    }
    if (type === 'bankCard') {
        return `Bank ${nameOfCard(ctx, command.cardId)}`;
    }
    if (type === 'playProperty' || type === 'placeProperty') {
        return `${nameOfCard(ctx, command.cardId)} to ${destination(ctx, command)}`;
    }
    if (type === 'moveProperty') {
        return `Move ${nameOfCard(ctx, command.cardId)} to ${destination(ctx, command)}`;
    }
    if (type === 'flipWild') {
        const entry = ctx.cards.get(command.cardId);
        return `Flip to ${districtName(ctx.view, otherSet(ctx.view, entry.card))}`;
    }
    if (type === 'addBuilding') {
        return `${nameOfCard(ctx, command.cardId)} on ${collectionName(ctx, command.collectionId)}`;
    }
    if (type === 'sayNo') {
        return 'Nope';
    }
    return move.label ?? type;
}

/** The confirm button's verb for a move that asks before sending. */
export function confirmVerb(ctx, move) {
    const command = move.command;
    if (command.type !== 'playAction') {
        return move.label ?? 'Play';
    }

    const abilityName = definitionOf(ctx.view, ctx.cards.get(command.cardId).card).ability.name;
    const verbs = {
        chargeRent: 'Charge rent',
        collectValue: 'Collect',
        stealProperty: 'Steal it',
        swapProperty: 'Swap',
        stealCollection: 'Take the set',
    };
    return verbs[abilityName] ?? 'Play';
}

/**
 * Whether the move waits for a confirm tap before it is sent (G1: only moves aimed at other
 * players; banking and laying properties go at once, and an illegal move never glows).
 */
export function needsConfirm(ctx, move) {
    const command = move.command;
    if (command.type !== 'playAction') {
        return false;
    }
    const abilityName = definitionOf(ctx.view, ctx.cards.get(command.cardId).card).ability.name;
    return abilityName !== 'drawCards';
}

// --- Hints ---------------------------------------------------------------------

// What kind of place a spot is, in words, for the hint above the hand.
function placeWords(ctx, spot) {
    if (spot.area === 'newCollection') {
        return 'a new district';
    }
    if (spot.area === 'play') {
        return 'the play area';
    }
    if (spot.cardId !== undefined) {
        if (spot.playerId === ctx.viewerId) {
            return 'one of your properties to give';
        }
        return 'a property to take';
    }
    if (spot.zoneId?.startsWith('bank:')) {
        return 'your bank';
    }
    if (spot.zoneId?.startsWith('collection:')) {
        if (spot.playerId !== undefined && spot.playerId !== ctx.viewerId) {
            return 'a full set to take';
        }
        return 'a district';
    }
    if (spot.playerId !== undefined) {
        return 'who pays';
    }
    return 'a glowing spot';
}

/** 'Tap your bank or a district' for the places glowing now. */
export function hintFor(ctx, targetSpots) {
    const words = [];
    for (const spot of targetSpots.values()) {
        const phrase = placeWords(ctx, spot);
        if (!words.includes(phrase)) {
            words.push(phrase);
        }
    }
    if (words.length === 0) {
        return null;
    }
    return `Tap ${words.join(' or ')}`;
}

// --- Requests ------------------------------------------------------------------

/** What the request asks for, in a few words: 'pay 6 rent for Old Town', 'Lantern Row'. */
export function requestAsk(ctx, request) {
    const payload = request.payload;
    if (request.kind === 'payValue') {
        if (payload.collectionId !== undefined) {
            return `${payload.amount} rent for ${collectionName(ctx, payload.collectionId)}`;
        }
        return `${payload.amount} to pay`;
    }
    if (request.kind === 'stealProperty') {
        return nameOfCard(ctx, payload.targetCardId);
    }
    if (request.kind === 'swapProperty') {
        return `${nameOfCard(ctx, payload.targetCardId)} for ${nameOfCard(ctx, payload.offeredCardId)}`;
    }
    if (request.kind === 'stealCollection') {
        // Once taken, the set lives on in a collection of the author's, so its id is gone.
        if (!findCollection(ctx.view, payload.targetCollectionId)) {
            return 'a full set';
        }
        return `the ${collectionName(ctx, payload.targetCollectionId)} set`;
    }
    return nameOfCard(ctx, request.sourceCardId);
}

// The target's first look at a request: what the author wants from them.
function targetTitle(ctx, request) {
    const author = ctx.nameOf(request.authorId);
    const payload = request.payload;
    if (request.kind === 'payValue') {
        return `Pay ${author} ${payload.amount}`;
    }
    if (request.kind === 'stealProperty') {
        return `${author} is stealing your ${nameOfCard(ctx, payload.targetCardId)}`;
    }
    if (request.kind === 'swapProperty') {
        return `${author} wants to swap`;
    }
    if (request.kind === 'stealCollection') {
        return `${author} is taking your ${collectionName(ctx, payload.targetCollectionId)} set`;
    }
    return `${author} played ${nameOfCard(ctx, request.sourceCardId)}`;
}

function targetDetail(ctx, request) {
    const source = nameOfCard(ctx, request.sourceCardId);
    const payload = request.payload;
    if (request.kind === 'payValue') {
        if (payload.collectionId !== undefined) {
            return `Rent for ${collectionName(ctx, payload.collectionId)}. Pick cards from your bank and districts; no change is given.`;
        }
        return `${source}. Pick cards from your bank and districts; no change is given.`;
    }
    if (request.kind === 'swapProperty') {
        return `Your ${nameOfCard(ctx, payload.targetCardId)} for their ${nameOfCard(ctx, payload.offeredCardId)}.`;
    }
    return `${source}.`;
}

/**
 * The request sheet's heading for the player who must answer: { title, detail }. Each Nope
 * passes the answer to the other side, so the author sees "Mia said Nope" and the target sees
 * "Jo said Nope back".
 */
export function requestHeading(ctx, request) {
    const chain = request.noChain;
    if (chain.length === 0) {
        return { title: targetTitle(ctx, request), detail: targetDetail(ctx, request) };
    }

    const lastNoper = ctx.nameOf(chain[chain.length - 1]);
    const source = nameOfCard(ctx, request.sourceCardId);
    const viewerIsAuthor = request.respondentId === request.authorId;
    if (viewerIsAuthor) {
        return {
            title: `${lastNoper} said Nope`,
            detail: `Your ${source} is cancelled unless you Nope back.`,
        };
    }
    return {
        title: `${lastNoper} said Nope back`,
        detail: `${source} goes ahead (${requestAsk(ctx, request)}) unless you Nope again.`,
    };
}

/** The banner line about an open request for everyone it isn't waiting on. */
export function requestBannerLine(ctx, request) {
    const author = ctx.nameOf(request.authorId);
    const target = ctx.nameOf(request.targetId);
    const respondent = ctx.nameOf(request.respondentId);
    const source = nameOfCard(ctx, request.sourceCardId);

    let line = `${author} → ${target}: ${source}, ${requestAsk(ctx, request)}`;
    if (request.noChain.length > 0) {
        line += ` · ${request.noChain.length} Nope${request.noChain.length > 1 ? 's' : ''}`;
    }
    if (request.respondentId === ctx.viewerId) {
        return lowerYouInside(`${line} · your answer`);
    }
    return lowerYouInside(`${line} · ${respondent} is deciding`);
}

/** The banner line while an author places the cards a request brought them. */
export function placingBannerLine(ctx, request, cards) {
    const names = cards.map((card) => cardName(ctx.view, card)).join(', ');
    return `${ctx.nameOf(request.authorId)} is placing ${names}`;
}

/** The Nope chain as chips: [the card played, 'Nope (Mia)', 'Nope (you)', ...]. */
export function nopeChainChips(ctx, request) {
    const chips = [nameOfCard(ctx, request.sourceCardId)];
    for (const playerId of request.noChain) {
        chips.push(`Nope (${ctx.nameOf(playerId)})`);
    }
    return chips;
}
