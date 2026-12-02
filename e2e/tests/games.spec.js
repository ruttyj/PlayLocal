// Each game played through the real UI: host link, room, invite link, ready, start, then every
// move tapped on the table (chosen from the legalMoves the client received).
import { expect, test } from '../support/fixtures.js';
import { autoplay } from '../support/autoplay.js';
import { chooseGame, openRoom, readyAndStart, waitForSameCommandCount } from '../support/lobby.js';
import * as playCount from '../support/drivers/playcount.js';
import * as playDeal from '../support/drivers/playdeal.js';
import * as playFlip from '../support/drivers/playflip.js';

// A PlayDeal match can run long, so it is capped; the cap is generous for one set to win.
const PLAYDEAL_MOVE_CAP = 250;

async function expectResultsEverywhere(players) {
    for (const player of players) {
        await expect(player.page.getByRole('list', { name: 'Ranking' })).toBeVisible();
    }
}

test('PlayCount: three players play a short match to the end', async ({ openPhone, server }) => {
    const table = await openRoom(openPhone, server, { guestNames: ['Gus', 'Ida'] });
    await chooseGame(table.host, 'playcount');
    await readyAndStart(table);

    const result = await autoplay(table.players, playCount);

    expect(result.finished).toBe(true);
    await expectResultsEverywhere(table.players);
});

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
