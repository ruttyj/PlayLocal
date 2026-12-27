// Taking a play back in PlaySkip, between two phones: the player on turn asks, and the other
// approves or declines.
import { expect, test } from '../support/fixtures.js';
import { autoplay } from '../support/autoplay.js';
import { chooseGame, openRoom, readyAndStart, waitForSameCommandCount } from '../support/lobby.js';
import * as playSkip from '../support/drivers/playskip.js';

// A phone with the browser's own bars showing: the line under the hand is below the screen.
const SMALL_SCREEN = { width: 360, height: 640 };

function viewsOf(players) {
    return players.map((player) => player.match.view);
}

/**
 * Plays on until a play can be taken back. Returns { asker, other, viewsBefore }: the player who made
 * it, the other one, and what each of `players` saw before it.
 */
async function playUntilUndoable(players) {
    while (true) {
        await waitForSameCommandCount(players);
        const viewsBefore = viewsOf(players);
        const { finished } = await autoplay(players, playSkip, { maxMoves: 1 });
        expect(finished, 'the match ended before any play could be taken back').toBe(false);

        const asker = players.find((player) => player.match.legalActions.includes('askUndo'));
        if (asker) {
            await waitForSameCommandCount(players);
            return { asker, other: players.find((player) => player !== asker), viewsBefore };
        }
    }
}

function placesOf(page) {
    const parts = ['.pc-builds', '.pc-board', '.pc-hand'];
    return Promise.all(parts.map((part) => page.locator(part).boundingBox()));
}

/** Asks without scrolling, and checks that nothing moves under a finger about to tap a card. */
async function askOnSmallScreen({ asker, other }) {
    const { page } = asker;
    await page.setViewportSize(SMALL_SCREEN);
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(asker.button('Undo')).toBeInViewport({ ratio: 1 });
    const placesBefore = await placesOf(page);

    await asker.tapButton('Undo');
    await expect(page.getByText(`Waiting for ${other.name}`, { exact: true })).toBeInViewport({ ratio: 1 });
    expect(await placesOf(page)).toEqual(placesBefore);
}

/** Every phone draws the build piles at the numbers the server has for them. */
async function expectPilesDrawn(players) {
    for (const { page, match } of players) {
        for (const { buildPile, value } of match.view.buildPiles) {
            const name = `Build pile ${buildPile}: ${value === 0 ? 'empty' : `at ${value}`}`;
            await expect(page.getByRole('img', { name, exact: true })).toBeVisible();
        }
    }
}

test('PlaySkip: a play goes back when the other player approves, and stands when they decline', async ({ openPhone, server }) => {
    const table = await openRoom(openPhone, server);
    const { players } = table;
    await chooseGame(table.host, 'playskip');
    await readyAndStart(table);

    const approved = await playUntilUndoable(players);
    await askOnSmallScreen(approved);
    // The question is still there after a refresh.
    await approved.other.page.reload();
    await approved.other.tapButton('Approve');
    await expect.poll(() => viewsOf(players)).toEqual(approved.viewsBefore);
    await expectPilesDrawn(players);

    // Everything is as it was, so the same play comes again.
    const declined = await playUntilUndoable(players);
    expect(declined.asker).toBe(approved.asker);
    const viewsAfter = viewsOf(players);
    await declined.asker.tapButton('Undo');
    await declined.other.button('Decline').press('Enter');
    await expect(declined.asker.page.getByText(`${declined.other.name} said no`)).toBeVisible();
    await expect(declined.asker.button('Undo')).toBeHidden();
    await expect.poll(() => viewsOf(players)).toEqual(viewsAfter);
    await expectPilesDrawn(players);

    await autoplay(players, playSkip, { maxMoves: 4 });
});
