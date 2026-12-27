// Continuing on another device: a player's QR code opens their seat of a running match on a second
// device, with cookies of its own, and both stay in the game.
import { expect, test } from '../support/fixtures.js';
import { autoplay } from '../support/autoplay.js';
import { chooseGame, openRoom, readyAndStart, waitForSameCommandCount } from '../support/lobby.js';
import * as playSkip from '../support/drivers/playskip.js';

/** Shows the player's QR code and returns the link in it. */
async function linkForAnotherDevice(player, inviteLink) {
    const answer = player.page.waitForResponse('**/api/identity/resume-code');
    await player.tapButton('Continue on another device');
    const { code } = await (await answer).json();

    const dialog = player.page.getByRole('dialog', { name: 'Continue on another device' });
    await expect(dialog.getByRole('img', { name: 'QR code to continue on another device' })).toBeVisible();
    await player.closeSheet(dialog);
    return `${inviteLink}?resume=${code}`;
}

test('PlaySkip: a QR code opens the same seat of a running match on a second device', async ({ openPhone, server }) => {
    const table = await openRoom(openPhone, server);
    const { host: computer, guests: [gus], inviteLink } = table;
    await chooseGame(computer, 'playskip');
    await readyAndStart(table);
    await autoplay(table.players, playSkip, { maxMoves: 3 });

    const link = await linkForAnotherDevice(computer, inviteLink);
    // A Player finds itself in the room by name, and this one is the same player.
    const phone = await openPhone(computer.name);
    await phone.page.goto(link);

    await phone.waitForMatch((match) => match.seat === computer.match.seat, 'the computer\'s seat');
    await expect(phone.page.getByRole('region', { name: 'Build piles' })).toBeVisible();
    expect(phone.playerId).toBe(computer.playerId);
    expect(phone.room.members).toHaveLength(2);
    expect(phone.page.url()).toBe(inviteLink);

    // The phone plays, and the computer sees it.
    await autoplay([phone, gus], playSkip, { maxMoves: 4 });
    await waitForSameCommandCount([computer, phone, gus]);

    // The phone goes away: the player is still there, and plays on from the computer.
    await phone.page.close();
    await autoplay(table.players, playSkip, { maxMoves: 4 });
    expect(gus.room.members.map((member) => member.online)).toEqual([true, true]);
});
