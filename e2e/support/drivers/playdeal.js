// PlayDeal through its table, with a plain strategy that keeps the match to one player's turns:
// draw, lay properties (into a district they fit, else a new district), bank everything else,
// end the turn. Action cards are banked rather than played, so nobody is ever asked to pay or
// answer, which keeps a capped match predictable while still tapping card -> place each move.
import { expect } from '@playwright/test';
import { handCard, selectCard, targetIn } from '../taps.js';

function ofType(moves, type) {
    return moves.filter((move) => move.command.type === type);
}

function targetsExistingDistrict(move) {
    return move.targets[0]?.zoneId?.startsWith('collection:') ?? false;
}

/**
 * The move to make: Draw or Discard when the turn calls for it; in the action phase a property
 * into a district it fits, then one into a new district, then banking a card, then End turn.
 */
export function chooseMove(moves) {
    for (const type of ['drawCards', 'discard']) {
        const [move] = ofType(moves, type);
        if (move) {
            return move;
        }
    }

    const properties = ofType(moves, 'playProperty');
    const intoDistrict = properties.find(targetsExistingDistrict);
    if (intoDistrict) {
        return intoDistrict;
    }
    if (properties.length > 0) {
        return properties[0];
    }

    const [bank] = ofType(moves, 'bankCard');
    if (bank) {
        return bank;
    }

    const [endTurn] = ofType(moves, 'endTurn');
    if (endTurn) {
        return endTurn;
    }
    throw new Error(`The PlayDeal driver has no strategy for these moves: ${JSON.stringify(moves.map((move) => move.command.type))}`);
}

// --- Taps ------------------------------------------------------------------------

// The turn's moves are the round phase ring beside the hand; its accessible name is the move.
function phaseRing(page, name) {
    return page.locator('.pd-phase').getByRole('button', { name, exact: true });
}

// Each card in the fan lies under the next one's left side, so a player taps the strip showing
// on its left; the centre may be covered when the hand is long.
const VISIBLE_STRIP_TAP = { x: 14 };

async function tapHandCard(player, cardId) {
    const { view } = player.match;
    const index = view.hand.findIndex((card) => card.id === cardId);
    const card = await handCard(player.page, `hand:${view.viewerId}`, index, view.hand.length);
    const box = await card.boundingBox();
    await selectCard(card, { position: { x: VISIBLE_STRIP_TAP.x, y: box.height / 2 } });
}

function targetFor(page, target) {
    if (target.area === 'newCollection') {
        return page.getByRole('button', { name: 'New district', exact: true });
    }
    return targetIn(page, target.zoneId);
}

// The discard sheet opens by itself when the turn ends over the hand limit; its button sends
// the suggested cards (the first ones in hand).
async function discard(page) {
    const dialog = page.getByRole('dialog', { name: 'Too many cards' });
    if (!(await dialog.isVisible())) {
        await phaseRing(page, 'Discard').tap();
    }
    await dialog.locator('.btn-primary').tap();
}

function isOutOfPlays(view) {
    return view.turn.actionsUsed >= view.settings.actionsPerTurn;
}

/**
 * Makes one move for `player` by tapping; returns the move. A player out of plays doesn't tap
 * End turn: the table's auto-end (on by default) sends it, and the caller waits for it to land.
 */
export async function playOneMove(player) {
    const move = chooseMove(player.legalMoves);
    const { page } = player;
    const { type } = move.command;

    if (type === 'drawCards') {
        await phaseRing(page, 'Draw').tap();
    } else if (type === 'endTurn') {
        if (!isOutOfPlays(player.match.view)) {
            await phaseRing(page, 'End turn').tap();
        }
    } else if (type === 'discard') {
        await discard(page);
    } else {
        await tapHandCard(player, move.command.cardId);
        await targetFor(page, move.targets[0]).tap();
    }
    return move;
}

// --- Consistency ------------------------------------------------------------------

/** Every card the view accounts for: hands (counted), banks, districts, deck, centre, pending. */
function cardsAccountedFor(view) {
    let total = view.deckCount + view.active.length + view.discard.length;
    for (const player of view.players) {
        total += player.handCount + player.bank.length;
        for (const collection of player.collections) {
            total += collection.cards.length;
        }
    }
    for (const pending of view.pending) {
        total += pending.cards.length;
    }
    return total;
}

/**
 * Checks that every seat sees the same match: the same position, the same turn, the same table,
 * each hand matching the count the others see, and no card gained or lost.
 */
export function expectConsistentTables(players) {
    const views = players.map((player) => player.match.view);
    const [first] = views;
    const cardTotal = cardsAccountedFor(first);

    for (const player of players) {
        const { view } = player.match;
        expect(player.match.commandCount).toBe(players[0].match.commandCount);
        expect(view.turn).toEqual(first.turn);
        expect(view.deckCount).toBe(first.deckCount);
        expect(cardsAccountedFor(view)).toBe(cardTotal);

        const me = view.players.find((record) => record.id === view.viewerId);
        expect(view.hand.length).toBe(me.handCount);
        for (const record of view.players) {
            const asFirstSeesIt = first.players.find((candidate) => candidate.id === record.id);
            expect(record.bank).toEqual(asFirstSeesIt.bank);
            expect(record.collections).toEqual(asFirstSeesIt.collections);
            expect(record.handCount).toBe(asFirstSeesIt.handCount);
        }
    }
}
