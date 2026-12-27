// Each game played through the real UI: host link, room, invite link, ready, start, then every
// move tapped on the table (chosen from the legalMoves the client received).
import { expect, test } from '../support/fixtures.js';
import { autoplay } from '../support/autoplay.js';
import { chooseGame, openRoom, readyAndStart, waitForSameCommandCount } from '../support/lobby.js';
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

test('PlaySkip: three players play a short match to the end', async ({ openPhone, server }) => {
    const table = await openRoom(openPhone, server, { guestNames: ['Gus', 'Ida'] });
    await chooseGame(table.host, 'playskip');
    await readyAndStart(table);

    const result = await autoplay(table.players, playSkip);

    expect(result.finished).toBe(true);
    await expectResultsEverywhere(table.players);
});

test('PlaySkip: the host makes up a special card, saves the deck as a preset, picks it again and plays it', async ({ openPhone, server }) => {
    const table = await openRoom(openPhone, server);
    const { host } = table;
    await chooseGame(host, 'playskip');
    await host.page.getByRole('button', { name: 'Change game' }).tap();
    const dialog = host.page.getByRole('dialog', { name: 'Choose a game' });

    await dialog.getByRole('switch', { name: 'Special cards' }).tap();
    await host.waitForRoom((room) => room.options.stepCards, 'the special cards to be on');
    await dialog.getByLabel('Operation').selectOption('TIMES');
    await dialog.getByLabel('Amount').fill('3');
    await dialog.getByRole('button', { name: 'Add card' }).tap();
    await host.waitForRoom((room) => room.options.deck.TIMES_3 === 1, 'the ×3 card');
    await dialog.getByLabel('×3 cards', { exact: true }).fill('30');
    await host.page.keyboard.press('Enter');
    await host.waitForRoom((room) => room.options.deck.TIMES_3 === 30, 'thirty ×3 cards');

    await dialog.getByText('Edit deck · 210 cards').tap();
    const moreWilds = dialog.getByRole('button', { name: 'More Wild cards' });
    await moreWilds.tap();
    await host.waitForRoom((room) => room.options.deck.WILD === 19, 'one more wild');
    // Disabled while the room answered, which only a real browser takes the focus away for.
    await expect(moreWilds).toBeFocused();

    await dialog.getByLabel('Preset name').fill('Triple night');
    await dialog.getByRole('button', { name: 'Save' }).tap();
    await expect(dialog.getByRole('button', { name: 'Triple night', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await dialog.getByRole('button', { name: 'Standard' }).tap();
    await host.waitForRoom((room) => !room.options.stepCards && room.options.deck.TIMES_3 === undefined, 'the standard deck');
    await dialog.getByRole('button', { name: 'Triple night', exact: true }).tap();
    await host.waitForRoom((room) => room.options.stepCards && room.options.deck.TIMES_3 === 30, 'the saved deck');
    await dialog.getByRole('button', { name: 'Play PlaySkip' }).tap();
    await readyAndStart(table);

    const result = await autoplay(table.players, playSkip);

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
