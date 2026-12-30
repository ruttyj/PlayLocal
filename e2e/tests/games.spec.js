// Each game played through the real UI: host link, room, invite link, ready, start, then every
// move tapped on the table (chosen from the legalMoves the client received).
import { expect, test } from '../support/fixtures.js';
import { autoplay } from '../support/autoplay.js';
import { chooseGame, openRoom, readyAndStart, waitForSameCommandCount } from '../support/lobby.js';
import { handCard, selectCard, targetIn } from '../support/taps.js';
import * as playSkip from '../support/drivers/playskip.js';
import * as playDeal from '../support/drivers/playdeal.js';
import * as playFlip from '../support/drivers/playflip.js';

// A PlayDeal match can run long, so it is capped; the cap is generous for one set to win.
const PLAYDEAL_MOVE_CAP = 250;

async function expectResultsEverywhere(players) {
    for (const player of players) {
        await expect(player.page.getByRole('list', { name: 'Ranking' })).toBeVisible();
    }
}

/** Drags a hand card onto a place that is only there once the card is picked up, and lights up under it. */
async function dragOnto(page, card, place) {
    const from = await card.boundingBox();
    const start = { x: from.x + 14, y: from.y + from.height / 2 };
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x, start.y - 20);
    const to = await place.boundingBox();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 5 });
    await expect(place).toHaveAttribute('data-drop-hover', '');
    await page.mouse.up();
}

/**
 * Discards, turn after turn, until the player on turn holds at least `counts` ({ KEY: count }) of these
 * cards, the only ones in the deck. Returns { page, player, cardInHand }, where cardInHand(key) finds one.
 */
async function turnWithCards(players, counts) {
    const keysOf = (player) => player.match.view.zones[`hand:${player.seat}`].cards.map((card) => card.key);
    const spareIn = (keys) => {
        const countOf = (key) => keys.filter((held) => held === key).length;
        const isShort = Object.keys(counts).some((key) => countOf(key) < counts[key]);
        return isShort ? keys.findIndex((key) => countOf(key) > counts[key]) : -1;
    };

    for (;;) {
        const player = players.find(({ legalMoves }) => legalMoves.some(({ command }) => command.type === 'discard'));
        const { page, seat } = player;
        const cardAt = (index) => handCard(page, `hand:${seat}`, index, keysOf(player).length);
        const spare = spareIn(keysOf(player));
        if (spare === -1) {
            return { page, player, cardInHand: (key) => cardAt(keysOf(player).indexOf(key)) };
        }

        const before = player.match.commandCount;
        await selectCard(await cardAt(spare));
        await targetIn(page, `discard:${seat}:1`).tap();
        await player.waitForMatch((match) => match.commandCount > before, 'the discard to land');
        await waitForSameCommandCount(players);
    }
}

test('PlaySkip: three players play a short match to the end', async ({ openPhone, server }) => {
    const table = await openRoom(openPhone, server, { guestNames: ['Gus', 'Ida'] });
    await chooseGame(table.host, 'playskip');
    await readyAndStart(table);

    const result = await autoplay(table.players, playSkip);

    expect(result.finished).toBe(true);
    await expectResultsEverywhere(table.players);
});

test('PlaySkip: the host makes a deck, changes, uses, renames, copies and deletes it, and plays with it', async ({ openPhone, server }) => {
    const table = await openRoom(openPhone, server);
    const { host, guests: [guest] } = table;
    await chooseGame(host, 'playskip');
    await host.page.getByRole('button', { name: 'Change game' }).tap();
    const sheet = host.page.getByRole('dialog', { name: 'Choose a game' });
    const deck = (name) => sheet.getByRole('listitem', { name, exact: true });
    const isTripleDeck = ({ options }) => options.stepCards && options.deck.TIMES_3 === 30 && options.deck.PLUS_1 === 19;

    await sheet.getByRole('button', { name: 'New deck' }).tap();
    const newDeck = host.page.getByRole('dialog', { name: 'New deck' });
    await newDeck.getByLabel('Deck name').fill('Triple night');
    await newDeck.getByRole('button', { name: 'times', exact: true }).tap();
    await newDeck.getByLabel('Amount', { exact: true }).fill('3');
    await newDeck.getByRole('button', { name: 'Add ×3' }).tap();
    await newDeck.getByLabel('×3 cards', { exact: true }).fill('30');
    await newDeck.getByRole('button', { name: 'Save', exact: true }).tap();
    await expect(deck('Triple night')).toContainText('192 cards');
    // Saving a deck changes nothing in the room.
    await expect(deck('Standard')).toHaveAttribute('aria-current', 'true');

    await deck('Triple night').getByRole('button', { name: 'Edit' }).tap();
    const editor = host.page.getByRole('dialog', { name: 'Edit deck' });
    await editor.getByRole('button', { name: 'More +1 cards' }).tap();
    await editor.getByRole('button', { name: 'Save and use' }).tap();
    await host.waitForRoom(isTripleDeck, 'the deck as it was saved');
    await expect(deck('Triple night')).toHaveAttribute('aria-current', 'true');
    await expect(guest.page.getByText('Special cards ×3')).toBeVisible();

    await deck('Triple night').getByRole('button', { name: 'Rename' }).tap();
    const renaming = host.page.getByRole('dialog', { name: 'Rename Triple night' });
    await renaming.getByLabel('Deck name').fill('Triple party');
    await renaming.getByRole('button', { name: 'Rename' }).tap();

    await deck('Standard').getByRole('button', { name: 'Use' }).tap();
    await host.waitForRoom((room) => !room.options.stepCards, 'the standard deck');
    await deck('Triple party').getByRole('button', { name: 'Use' }).tap();
    await host.waitForRoom(isTripleDeck, 'the saved deck again');

    await deck('Triple party').getByRole('button', { name: 'Duplicate' }).tap();
    await deck('Triple party copy').getByRole('button', { name: 'Delete' }).tap();
    await expect(deck('Triple party copy')).toBeHidden();
    // The toast lies over the open sheet, which must neither keep the tap nor close on it.
    await host.page.getByRole('button', { name: 'Undo' }).tap();
    await deck('Triple party copy').getByRole('button', { name: 'Delete' }).tap();
    await expect(deck('Triple party copy')).toBeHidden();
    await expect(deck('Triple party')).toHaveAttribute('aria-current', 'true');

    await sheet.getByRole('button', { name: 'Play PlaySkip' }).tap();
    await readyAndStart(table);

    const result = await autoplay(table.players, playSkip);

    expect(result.finished).toBe(true);
    await expectResultsEverywhere(table.players);
});

test('PlaySkip: a ± takes a pile down from its left half and up from its right half, on every screen', async ({ openPhone, server }) => {
    const table = await openRoom(openPhone, server);
    const { host, guests: [guest], players } = table;
    await chooseGame(host, 'playskip');
    await host.page.getByRole('button', { name: 'Change game' }).tap();
    const sheet = host.page.getByRole('dialog', { name: 'Choose a game' });
    await sheet.getByRole('button', { name: 'New deck' }).tap();
    const editor = host.page.getByRole('dialog', { name: 'New deck' });
    await editor.getByLabel('Deck name').fill('Up or down');
    // Nothing but ±2, so that whoever starts has one.
    for (const card of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, '+1']) {
        await editor.getByLabel(`${card} cards`, { exact: true }).fill('0');
    }
    await editor.getByRole('button', { name: 'plus or minus' }).tap();
    await editor.getByLabel('Amount', { exact: true }).fill('2');
    await editor.getByRole('button', { name: 'Add ±2' }).tap();
    await editor.getByLabel('±2 cards', { exact: true }).fill('100');
    await editor.getByRole('button', { name: 'Save and use' }).tap();
    await expect(guest.page.getByText('Special cards ±2')).toBeVisible();
    await sheet.getByRole('button', { name: 'Play PlaySkip' }).tap();
    await readyAndStart(table);

    const { page, seat } = players.find((player) => player.legalMoves.length > 0);
    const pilesSeen = () => players.map(({ match }) => match.view.buildPiles.map(({ value }) => value));
    await dragOnto(page, await handCard(page, `hand:${seat}`, 0, 5), page.getByRole('button', { name: 'Play on build pile 2 (−2 makes it 10)' }));
    await expect.poll(pilesSeen).toEqual([[0, 10, 0, 0], [0, 10, 0, 0]]);
    await playSkip.expectPilesDrawn(players);

    await selectCard(await handCard(page, `hand:${seat}`, 0, 4));
    await page.getByRole('button', { name: 'Play on build pile 3 (+2 makes it 2)' }).tap();
    await expect.poll(pilesSeen).toEqual([[0, 10, 2, 0], [0, 10, 2, 0]]);
    await playSkip.expectPilesDrawn(players);

    const result = await autoplay(players, playSkip);
    expect(result.finished).toBe(true);
    await expectResultsEverywhere(players);
});

test('PlaySkip: a ×÷ divides from a pile\'s left half and multiplies from its right half, but not on an empty pile', async ({ openPhone, server }) => {
    const table = await openRoom(openPhone, server);
    const { host, guests: [guest], players } = table;
    await chooseGame(host, 'playskip');
    await host.page.getByRole('button', { name: 'Change game' }).tap();
    const sheet = host.page.getByRole('dialog', { name: 'Choose a game' });
    await sheet.getByRole('button', { name: 'New deck' }).tap();
    const editor = host.page.getByRole('dialog', { name: 'New deck' });
    await editor.getByLabel('Deck name').fill('Half or double');
    for (const card of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, '+1']) {
        await editor.getByLabel(`${card} cards`, { exact: true }).fill('0');
    }
    await editor.getByLabel('Amount', { exact: true }).fill('6');
    await editor.getByRole('button', { name: 'Add +6' }).tap();
    await editor.getByLabel('+6 cards', { exact: true }).fill('100');
    await editor.getByRole('button', { name: 'times or divide', exact: true }).tap();
    await editor.getByLabel('Amount', { exact: true }).fill('2');
    await editor.getByRole('button', { name: 'Add times or divide 2' }).tap();
    await editor.getByLabel('times or divide 2 cards', { exact: true }).fill('100');
    await editor.getByRole('button', { name: 'Save and use' }).tap();
    await expect(guest.page.getByText('Special cards +6, ×÷2')).toBeVisible();
    await sheet.getByRole('button', { name: 'Play PlaySkip' }).tap();
    await readyAndStart(table);

    const { page, player, cardInHand } = await turnWithCards(players, { PLUS_6: 1, TIMES_OR_DIVIDE_2: 2 });
    const pilesSeen = () => players.map(({ match }) => match.view.buildPiles.map(({ value }) => value));
    const places = page.getByRole('button', { name: /^Play on build pile/ });

    await selectCard(await cardInHand('TIMES_OR_DIVIDE_2'));
    await expect(places).toHaveCount(0);

    await selectCard(await cardInHand('PLUS_6'));
    await page.getByRole('button', { name: 'Play on build pile 2 (+6 makes it 6)' }).tap();
    await expect.poll(pilesSeen).toEqual([[0, 6, 0, 0], [0, 6, 0, 0]]);
    await playSkip.expectPilesDrawn([player]);

    const divideHalf = page.getByRole('button', { name: 'Play on build pile 2 (÷2 makes it 3)' });
    await selectCard(await cardInHand('TIMES_OR_DIVIDE_2'));
    await expect(places).toHaveCount(2);
    const left = await divideHalf.boundingBox();
    const right = await page.getByRole('button', { name: 'Play on build pile 2 (×2 makes 12 · clears)' }).boundingBox();
    expect(left.x).toBeLessThan(right.x);
    await divideHalf.tap();
    await expect.poll(pilesSeen).toEqual([[0, 3, 0, 0], [0, 3, 0, 0]]);
    await playSkip.expectPilesDrawn(players);

    await selectCard(await cardInHand('TIMES_OR_DIVIDE_2'));
    await page.getByRole('button', { name: 'Play on build pile 2 (×2 makes it 6)' }).tap();
    await expect.poll(pilesSeen).toEqual([[0, 6, 0, 0], [0, 6, 0, 0]]);
    await playSkip.expectPilesDrawn(players);
});

test('PlaySkip Swap replaces only the selected cards and survives a refresh', async ({ openPhone, server }) => {
    const table = await openRoom(openPhone, server);
    const { host, players } = table;
    await chooseGame(host, 'playskip');
    await host.tapButton('Change game');
    const sheet = host.page.getByRole('dialog', { name: 'Choose a game' });
    await sheet.getByRole('button', { name: 'New deck' }).tap();
    const editor = host.page.getByRole('dialog', { name: 'New deck' });
    await editor.getByLabel('Deck name').fill('Fresh hand');
    // A deck of Swaps guarantees the opening play. Physical ids distinguish the replacements.
    for (const card of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, '+1']) {
        await editor.getByLabel(`${card} cards`, { exact: true }).fill('0');
    }
    await editor.getByLabel('Swap cards', { exact: true }).fill('100');
    await editor.getByRole('button', { name: 'Save and use' }).tap();
    await expect(table.guests[0].page.getByText('Special cards Swap')).toBeVisible();
    await sheet.getByRole('button', { name: 'Play PlaySkip' }).tap();
    await readyAndStart(table);

    const active = players.find((player) => player.legalMoves.length > 0);
    const other = players.find((player) => player !== active);
    const { page, seat } = active;
    const handId = `hand:${seat}`;
    const hand = () => active.match.view.zones[handId].cards.map((card) => card.id);
    const [, first, kept, second, last] = hand();
    await page.setViewportSize({ width: 360, height: 740 });
    await expect(page.locator('.pc-build')).toHaveCount(4);
    await expect(page.getByRole('img', { name: 'Action pile, empty' })).toBeInViewport({ ratio: 1 });
    await selectCard(await handCard(page, handId, 0, 5));
    await active.tapButton('Play Swap on Action pile');
    await active.waitForMatch((match) => match.view.turn.phase === 'swap', 'the choice of cards');
    await page.reload();
    // The height a phone's browser bars leave. Both answers stay in sight, and the pile takes no second tap.
    await page.setViewportSize({ width: 390, height: 664 });
    await expect(active.button('Keep hand')).toBeInViewport({ ratio: 1 });
    await expect(active.button('Pick cards')).toBeInViewport({ ratio: 1 });
    await expect(active.button('Pick cards')).toBeDisabled();
    await expect(other.button('Keep hand')).toHaveCount(0);
    await expect(other.button('Pick cards')).toHaveCount(0);
    await selectCard(await handCard(page, handId, 0, 4));
    await selectCard(await handCard(page, handId, 2, 4));
    await expect(active.button('Confirm 2 cards to swap')).toBeInViewport({ ratio: 1 });
    await active.tapButton('Confirm 2 cards to swap');
    await active.waitForMatch((match) => match.commandCount === 2, 'the redraw');
    await waitForSameCommandCount(players);
    expect(hand()).toHaveLength(4);
    expect(hand().slice(0, 2)).toEqual([kept, last]);
    expect(hand()).not.toContain(first);
    expect(hand()).not.toContain(second);
    expect(active.match.view.turn).toEqual({ playerId: seat, phase: 'play' });
    expect(other.match.view.zones[handId]).toEqual({ count: 4 });
    // The used Swap has gone back into the deck.
    expect(other.match.view.zones.action).toEqual({ count: 0, top: null });
    // A tall desktop layout is constrained by the width of the shared piles.
    await page.setViewportSize({ width: 960, height: 1400 });
    await expect(page.locator('.pc-table')).toHaveAttribute('data-wide', '');
    await expect(page.getByRole('img', { name: 'Action pile, empty' })).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('img', { name: 'Build pile 1: empty' })).toBeInViewport({ ratio: 1 });
});

for (const gameId of ['playskip', 'playdeal', 'playflip']) {
    test(`${gameId}: the top bar's full screen button works on a phone`, async ({ openPhone, server }) => {
        const table = await openRoom(openPhone, server);
        await chooseGame(table.host, gameId);
        await readyAndStart(table);
        const { host } = table;
        const isFullScreen = () => host.page.evaluate(() => document.fullscreenElement === document.documentElement);

        for (const name of ['Full screen', 'Menu', 'Mute sounds']) {
            await expect(host.button(name)).toBeInViewport({ ratio: 1 });
        }
        await host.tapButton('Full screen');
        await expect(host.button('Exit full screen')).toBeInViewport({ ratio: 1 });
        expect(await isFullScreen()).toBe(true);
        // A sheet still opens over the table.
        await host.tapButton('Menu');
        await expect(host.button('Rules')).toBeVisible();
        await host.page.keyboard.press('Escape');
        await expect(host.button('Rules')).toBeHidden();
        await host.tapButton('Exit full screen');
        await expect(host.button('Full screen')).toBeVisible();
        expect(await isFullScreen()).toBe(false);
    });
}

test('PlayFlip: four players play to a low target score', async ({ openPhone, server }) => {
    const table = await openRoom(openPhone, server, { guestNames: ['Gus', 'Ida', 'Jo'] });
    await chooseGame(table.host, 'playflip');
    await readyAndStart(table);

    const result = await autoplay(table.players, playFlip);

    expect(result.finished).toBe(true);
    await expectResultsEverywhere(table.players);
});

test('PlayDeal: two players play to one set (capped) and every seat agrees', async ({ openPhone, server }) => {
    const table = await openRoom(openPhone, server, { guestNames: ['Gus'] });
    await chooseGame(table.host, 'playdeal');
    await readyAndStart(table);

    const result = await autoplay(table.players, playDeal, { maxMoves: PLAYDEAL_MOVE_CAP });
    test.info().annotations.push({ type: 'playdeal', description: `${result.moves} moves, finished: ${result.finished}` });

    await waitForSameCommandCount(table.players);
    playDeal.expectConsistentTables(table.players);
    if (result.finished) {
        await expectResultsEverywhere(table.players);
    }
});
