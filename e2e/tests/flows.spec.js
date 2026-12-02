// The room's life around the matches: rematch and switching games, a guest refreshing or losing
// their connection, the server restarting mid-match, kicking and rejoining, and invite links
// on the launcher's public URL.
import { expect, test } from '../support/fixtures.js';
import { autoplay } from '../support/autoplay.js';
import { waitUntil } from '../support/Player.js';
import { chooseGame, openRoom, readyAndStart, waitForMatchStart, waitForSameCommandCount } from '../support/lobby.js';
import * as playCount from '../support/drivers/playcount.js';
import * as playFlip from '../support/drivers/playflip.js';

const PUBLIC_URL = 'https://quiet-river-1234.trycloudflare.com';

function reconnectBanner(player) {
    return player.page.getByRole('status').filter({ hasText: /Reconnecting|offline/ });
}

async function expectPlayCountTable(player) {
    await expect(player.page.getByRole('region', { name: 'Build piles' })).toBeVisible();
}

test('results -> rematch; then back to the lobby, switch game and start', async ({ openPhone, server }) => {
    const table = await openRoom(openPhone, server, { guestNames: ['Gus', 'Ida'] });
    await chooseGame(table.host, 'playflip');
    await readyAndStart(table);
    const firstMatchId = table.host.room.match.id;
    expect((await autoplay(table.players, playFlip)).finished).toBe(true);

    await table.host.tapButton('Rematch');
    await waitForMatchStart(table.players);
    expect(table.host.room.match.id).not.toBe(firstMatchId);
    expect((await autoplay(table.players, playFlip)).finished).toBe(true);

    await table.host.tapButton('Back to lobby');
    for (const player of table.players) {
        await player.waitForLobby();
    }
    await chooseGame(table.host, 'playcount');
    await readyAndStart(table);
    for (const player of table.players) {
        await expectPlayCountTable(player);
    }
    await autoplay(table.players, playCount, { maxMoves: 4 });
});

test('a guest refreshing mid-match keeps their seat; going offline shows and clears the banner', async ({ openPhone, server }) => {
    const table = await openRoom(openPhone, server, { guestNames: ['Gus'] });
    const [guest] = table.guests;
    await chooseGame(table.host, 'playcount');
    await readyAndStart(table);
    await autoplay(table.players, playCount, { maxMoves: 5 });
    const seatBefore = guest.match.seat;

    guest.match = null;
    await guest.page.reload();
    await guest.waitForMatch((match) => match.seat === seatBefore, 'their seat back after the refresh');
    await expectPlayCountTable(guest);
    await expect(guest.page.getByLabel('Your name')).toBeHidden();

    await guest.context.setOffline(true);
    await expect(reconnectBanner(guest)).toBeVisible();
    await guest.context.setOffline(false);
    await expect(reconnectBanner(guest)).toBeHidden();

    expect((await autoplay(table.players, playCount)).finished).toBe(true);
});

test('the server restarting mid-match: everyone reconnects and the match carries on', async ({ openPhone, server }) => {
    const table = await openRoom(openPhone, server, { guestNames: ['Gus', 'Ida'] });
    await chooseGame(table.host, 'playcount');
    await readyAndStart(table);
    await autoplay(table.players, playCount, { maxMoves: 6 });
    await waitForSameCommandCount(table.players);
    const commandCount = table.host.match.commandCount;
    const welcomes = table.players.map((player) => player.welcomes);

    await server.kill();
    for (const player of table.players) {
        await expect(reconnectBanner(player)).toBeVisible();
    }
    await server.start();

    for (const [index, player] of table.players.entries()) {
        await waitUntil(() => player.welcomes > welcomes[index], { message: `${player.name} to reconnect`, timeout: 30_000 });
        await expect(reconnectBanner(player)).toBeHidden();
        await player.waitForMatch((match) => match.commandCount === commandCount, 'the match where it was');
        await expectPlayCountTable(player);
    }

    expect((await autoplay(table.players, playCount)).finished).toBe(true);
});

test('the host kicks a guest, who can come back by the invite link', async ({ openPhone, server }) => {
    const table = await openRoom(openPhone, server, { guestNames: ['Gus', 'Ida'] });
    const [gus] = table.guests;
    const { host } = table;

    await host.page.getByRole('button', { name: /^Gus\b/ }).tap();
    const confirm = host.page.getByRole('dialog', { name: 'Remove Gus?' });
    await confirm.getByRole('button', { name: 'Remove', exact: true }).tap();

    await expect(gus.page.getByRole('heading', { name: 'You\'re out of this room' })).toBeVisible();
    await host.waitForRoom((room) => room.members.length === 2, 'Gus to be gone');

    await gus.tapButton('Go to start');
    await gus.page.waitForURL(`${server.origin}/`);
    await gus.page.goto(table.inviteLink);
    await gus.waitForLobby();
    await host.waitForRoom((room) => room.members.some((member) => member.displayName === 'Gus'), 'Gus to be back');

    await chooseGame(host, 'playcount');
    await readyAndStart(table);
    await expectPlayCountTable(gus);
});

test('invite links use the public URL once the launcher sets one', async ({ openPhone, server }) => {
    const { host, code } = await openRoom(openPhone, server, { guestNames: [] });

    // A trailing slash and path are dropped: the server keeps the origin only.
    const stored = await server.setPublicUrl(`${PUBLIC_URL}/some/path`);
    expect(stored.publicUrl).toBe(PUBLIC_URL);
    const publicLink = `${PUBLIC_URL}/r/${code}`;
    const invite = await host.openInviteSheet();
    await expect(invite.link).toHaveText(publicLink);

    await invite.dialog.getByRole('button', { name: 'Copy', exact: true }).tap();
    await expect(host.page.getByText('Link copied')).toBeVisible();
    const copied = await host.page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toBe(publicLink);
    await host.closeSheet(invite.dialog);

    // The tunnel going down falls back to the page's own origin.
    await server.setPublicUrl(null);
    const fallback = await host.openInviteSheet();
    await expect(fallback.link).toHaveText(`${server.origin}/r/${code}`);
});
