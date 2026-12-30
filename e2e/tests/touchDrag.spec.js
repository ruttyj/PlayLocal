// Cards dragged with a finger. The touches go in through DevTools, below the page, so Chromium decides
// itself whether to scroll and take the pointer away: mouse and made-up pointer events never show that.
import { expect, test } from '../support/fixtures.js';
import { chooseGame, openRoom, readyAndStart, waitForSameCommandCount } from '../support/lobby.js';
import { handCard } from '../support/taps.js';
import * as playDeal from '../support/drivers/playdeal.js';

const SCREENS = [{ width: 390, height: 664 }, { width: 320, height: 568 }, { width: 740, height: 360 }];
const STEPS = 12;

/** Moves one finger through `points`, slowly enough for the browser to start a scroll if it wants to. */
async function touchAlong(page, points) {
    const client = await page.context().newCDPSession(page);
    const touch = (type, touchPoints) => client.send('Input.dispatchTouchEvent', { type, touchPoints });
    await touch('touchStart', [points[0]]);
    for (let index = 1; index < points.length; index += 1) {
        const from = points[index - 1];
        const to = points[index];
        for (let step = 1; step <= STEPS; step += 1) {
            const part = step / STEPS;
            await touch('touchMove', [{ x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part }]);
            await page.waitForTimeout(16);
        }
    }
    await touch('touchEnd', []);
    await client.detach();
}

async function middleOf(locator) {
    const box = await locator.boundingBox();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Where a fanned card shows beside the next one. */
async function gripOf(card) {
    const box = await card.boundingBox();
    return { x: box.x + 12, y: box.y + box.height / 2 };
}

const pageScroll = (page) => page.evaluate(() => window.scrollY);

/** Makes the page taller than any screen, so that a touch the page doesn't claim does scroll it. */
async function makePageTall(page) {
    await page.addStyleTag({ content: 'main { padding-bottom: 600px !important; }' });
}

test('PlaySkip: a finger drags a card without scrolling the page, and still scrolls it from elsewhere', async ({ openPhone, server }) => {
    const table = await openRoom(openPhone, server);
    await chooseGame(table.host, 'playskip');
    await readyAndStart(table);
    for (const { page } of table.players) {
        await makePageTall(page);
    }

    const opponents = table.host.page.locator('.pc-opponents');
    const start = await middleOf(opponents);
    await touchAlong(table.host.page, [start, { x: start.x, y: start.y - 80 }]);
    await expect.poll(() => pageScroll(table.host.page)).toBeGreaterThan(20);

    for (const screen of SCREENS) {
        await waitForSameCommandCount(table.players);
        const active = table.players.find(({ match, seat }) => match.view.turn.playerId === seat);
        const { page, seat } = active;
        await page.setViewportSize(screen);
        const hand = active.match.view.zones[`hand:${seat}`].cards;
        const card = await handCard(page, `hand:${seat}`, 0, hand.length);
        await card.scrollIntoViewIfNeeded();
        const discardPile = page.locator('.pc-board__piles .pc-discard').first();
        await expect(discardPile).toBeInViewport();
        const scrolledTo = await pageScroll(page);

        await touchAlong(page, [await gripOf(card), await middleOf(discardPile)]);

        await active.waitForMatch((match) => match.view.turn.playerId !== seat, 'the discard to end the turn');
        expect(await pageScroll(page)).toBe(scrolledTo);
    }
});

test('PlayDeal: in a hand that scrolls, a finger scrolls it sideways and drags a card out of it', async ({ openPhone, server }) => {
    const table = await openRoom(openPhone, server);
    await chooseGame(table.host, 'playdeal');
    await readyAndStart(table);
    const active = table.players.find((player) => player.legalMoves.length > 0);
    const { page } = active;
    // Narrow enough for the opening hand not to fit.
    await page.setViewportSize({ width: 220, height: 900 });
    await makePageTall(page);
    await playDeal.playOneMove(active);
    await active.waitForMatch(() => active.legalMoves.some((move) => move.command.type === 'bankCard'), 'a card to bank');

    const { view } = active.match;
    const hand = page.locator(`[data-zone-id="hand:${view.viewerId}"]`);
    await expect(hand).toHaveAttribute('data-scrolls', '');
    await hand.scrollIntoViewIfNeeded();
    const handScroll = () => hand.evaluate((element) => element.scrollLeft);
    const scrolledTo = await pageScroll(page);

    const grip = await middleOf(hand);
    await touchAlong(page, [grip, { x: grip.x - 60, y: grip.y - 6 }]);
    await expect.poll(handScroll).toBeGreaterThan(0);
    expect(active.match.view.hand.length).toBe(view.hand.length);

    const move = active.legalMoves.find(({ command }) => command.type === 'bankCard');
    const index = view.hand.findIndex((card) => card.id === move.command.cardId);
    const card = await handCard(page, `hand:${view.viewerId}`, index, view.hand.length);
    await card.scrollIntoViewIfNeeded();
    const bank = page.locator(`[data-zone-id="${move.targets[0].zoneId}"]`).first();
    await expect(bank).toBeInViewport();
    const from = await gripOf(card);
    await touchAlong(page, [from, { x: from.x + 30, y: from.y - 8 }, await middleOf(bank)]);

    await active.waitForMatch((match) => match.view.hand.length === view.hand.length - 1, 'the banked card to leave the hand');
    expect(await pageScroll(page)).toBe(scrolledTo);
});
