// Taking a play or a discard back in PlaySkip, between two phones: the player who made it asks, and the
// other approves or declines.
import { expect, test } from '../support/fixtures.js';
import { autoplay } from '../support/autoplay.js';
import { chooseGame, openRoom, readyAndStart, waitForSameCommandCount } from '../support/lobby.js';
import * as playSkip from '../support/drivers/playskip.js';

// A phone with the browser's own bars showing: the line under the hand is below the screen.
const SMALL_SCREEN = { width: 360, height: 640 };

function viewsOf(players) {
    return players.map((player) => player.match.view);
}

/** Whether the player can take back a 'play', which is in their own turn, or a 'discard', which ended it. */
function canTakeBack({ match, seat }, kind) {
    const isOnTurn = match.view.turn.playerId === seat;
    return match.legalActions.includes('askUndo') && isOnTurn === (kind === 'play');
}

/**
 * Plays on until a play or discard (`kind`) can be taken back. Returns { asker, other, viewsBefore }: the
 * player who made it, the other one, and what each of `players` saw before it.
 */
async function playUntilUndoable(players, kind) {
    while (true) {
        await waitForSameCommandCount(players);
        const viewsBefore = viewsOf(players);
        const { finished } = await autoplay(players, playSkip, { maxMoves: 1 });
        expect(finished, 'the match ended before anything could be taken back').toBe(false);
        await waitForSameCommandCount(players);

        const asker = players.find((player) => canTakeBack(player, kind));
        if (asker) {
            return { asker, other: players.find((player) => player !== asker), viewsBefore };
        }
    }
}

function placesOf(page) {
    const parts = ['.pc-builds', '.pc-board', '.pc-hand'];
    return Promise.all(parts.map((part) => page.locator(part).boundingBox()));
}

/** The hand sinks back onto the table for a moment after a turn ends. */
function waitForHandToSettle(page) {
    return page.locator('.pc-hand').evaluate((hand) => Promise.all(hand.getAnimations().map((animation) => animation.finished)));
}

/**
 * Asks without scrolling, and checks that nothing moves under a finger about to tap a card: the
 * asker's, and after a discard also the other player's, whose turn it is then.
 */
async function askOnSmallScreen({ asker, other }, kind) {
    const { page } = asker;
    for (const player of [asker, other]) {
        await player.page.setViewportSize(SMALL_SCREEN);
        await player.page.evaluate(() => window.scrollTo(0, 0));
        await waitForHandToSettle(player.page);
    }
    await expect(asker.button('Undo')).toBeInViewport({ ratio: 1 });
    const placesBefore = await placesOf(page);
    const otherPlacesBefore = await placesOf(other.page);

    await asker.tapButton('Undo');
    await expect(page.getByText(`Waiting for ${other.name}`, { exact: true })).toBeInViewport({ ratio: 1 });
    expect(await placesOf(page)).toEqual(placesBefore);

    await expect(other.button('Approve')).toBeInViewport({ ratio: 1 });
    if (kind === 'discard') {
        expect(await placesOf(other.page)).toEqual(otherPlacesBefore);
    }
}

async function takeBackAndDecline(openPhone, server, kind) {
    const table = await openRoom(openPhone, server);
    const { players } = table;
    await chooseGame(table.host, 'playskip');
    await readyAndStart(table);

    const approved = await playUntilUndoable(players, kind);
    await askOnSmallScreen(approved, kind);
    // The question is still there after a refresh.
    await approved.other.page.reload();
    await approved.other.tapButton('Approve');
    await expect.poll(() => viewsOf(players)).toEqual(approved.viewsBefore);
    await playSkip.expectPilesDrawn(players);

    // Everything is as it was, so the same move comes again.
    const declined = await playUntilUndoable(players, kind);
    expect(declined.asker).toBe(approved.asker);
    const viewsAfter = viewsOf(players);
    await declined.asker.tapButton('Undo');
    await declined.other.button('Decline').press('Enter');
    await expect(declined.asker.page.getByText(`${declined.other.name} said no`)).toBeVisible();
    await expect(declined.asker.button('Undo')).toBeHidden();
    await expect.poll(() => viewsOf(players)).toEqual(viewsAfter);
    await playSkip.expectPilesDrawn(players);

    await autoplay(players, playSkip, { maxMoves: 4 });
}

for (const kind of ['play', 'discard']) {
    test(`PlaySkip: a ${kind} goes back when the other player approves, and stands when they decline`, async ({ openPhone, server }) => {
        await takeBackAndDecline(openPhone, server, kind);
    });
}
