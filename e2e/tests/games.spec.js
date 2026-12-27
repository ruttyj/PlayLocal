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

test('PlaySkip: the host makes a deck, changes, uses, renames, copies and deletes it, and plays with it', async ({ openPhone, server }) => {
    const table = await openRoom(openPhone, server);
    const { host, guests: [guest] } = table;
    await chooseGame(host, 'playskip');
    await host.page.getByRole('button', { name: 'Change game' }).tap();
    const sheet = host.page.getByRole('dialog', { name: 'Choose a game' });
    const deck = (name) => sheet.getByRole('listitem', { name, exact: true });
    const isTripleDeck = ({ options }) => options.stepCards && options.deck.TIMES_3 === 30 && options.deck.WILD === 19;

    await sheet.getByRole('button', { name: 'New deck' }).tap();
    const newDeck = host.page.getByRole('dialog', { name: 'New deck' });
    await newDeck.getByLabel('Deck name').fill('Triple night');
    await newDeck.getByRole('button', { name: 'times' }).tap();
    await newDeck.getByLabel('Amount', { exact: true }).fill('3');
    await newDeck.getByRole('button', { name: 'Add ×3' }).tap();
    await newDeck.getByLabel('×3 cards', { exact: true }).fill('30');
    await newDeck.getByRole('button', { name: 'Save', exact: true }).tap();
    await expect(deck('Triple night')).toContainText('192 cards');
    // Saving a deck changes nothing in the room.
    await expect(deck('Standard')).toHaveAttribute('aria-current', 'true');

    await deck('Triple night').getByRole('button', { name: 'Edit' }).tap();
    const editor = host.page.getByRole('dialog', { name: 'Edit deck' });
    await editor.getByRole('button', { name: 'More Wild cards' }).tap();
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
