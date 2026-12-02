// Lobby flows through the UI: the host opens their link and makes a room, guests arrive by the
// invite link, the host picks a game and its options, everyone readies, the host starts.
import { expect } from '@playwright/test';
import { waitUntil } from './Player.js';

export const GAME_NAMES = { playcount: 'PlayCount', playflip: 'PlayFlip', playdeal: 'PlayDeal' };

// Option taps that make each game short enough for a test, as [stepper button, taps]:
//   PlayCount stock Auto -> 5 (the first "less" from Auto lands on the minimum)
//   PlayFlip target 200 -> 50
//   PlayDeal sets to win 3 -> 1
export const QUICK_OPTIONS = {
    playcount: [['Less Stock size', 1]],
    playflip: [['Less Target score', 3]],
    playdeal: [['Less Sets to win', 2]],
};

/**
 * The host (from the host link) in a new room plus `guestNames` joined by its invite link.
 * `openPhone(name)` is the fixture that opens a Player.
 * Returns { host, guests, players (host first), code, inviteLink }.
 */
export async function openRoom(openPhone, server, { hostName = 'Hana', guestNames = ['Gus'] } = {}) {
    const host = await openPhone(hostName);
    await host.openHostLink();
    const code = await host.createRoom();

    const inviteLink = `${server.origin}/r/${code}`;
    const invite = await host.openInviteSheet();
    await expect(invite.link).toHaveText(inviteLink);
    await host.closeSheet(invite.dialog);

    const guests = [];
    for (const name of guestNames) {
        const guest = await openPhone(name);
        await guest.joinByLink(inviteLink);
        guests.push(guest);
    }
    await host.waitForRoom((room) => room.members.length === guestNames.length + 1, 'everyone in the lobby');

    return { host, guests, players: [host, ...guests], code, inviteLink };
}

/** The host's "Change game" sheet: picks the game and taps its quick options. */
export async function chooseGame(host, gameId) {
    const name = GAME_NAMES[gameId];
    await host.page.getByRole('button', { name: 'Change game' }).tap();
    const dialog = host.page.getByRole('dialog', { name: 'Choose a game' });
    await expect(dialog).toBeVisible();

    if (host.room.gameId !== gameId) {
        await dialog.getByRole('button', { name: new RegExp(`^${name}\\b`) }).tap();
        await host.waitForRoom((room) => room.gameId === gameId, `the room to switch to ${name}`);
    }
    await expect(dialog.getByText(`${name} options`)).toBeVisible();

    for (const [buttonName, taps] of QUICK_OPTIONS[gameId]) {
        for (let tap = 0; tap < taps; tap += 1) {
            const version = host.room.version;
            await dialog.getByRole('button', { name: buttonName }).tap();
            await host.waitForRoom((room) => room.version > version, `${buttonName} to apply`);
        }
    }

    await dialog.getByRole('button', { name: `Play ${name}` }).tap();
    await expect(dialog).toBeHidden();
}

/** Every guest taps Ready, then the host taps Start; resolves once every seat has its match. */
export async function readyAndStart({ host, guests }) {
    for (const guest of guests) {
        await guest.tapButton('Ready');
        await expect(guest.button('Not ready')).toBeVisible();
    }
    await host.tapButton('Start');
    await waitForMatchStart([host, ...guests]);
}

export async function waitForMatchStart(players) {
    for (const player of players) {
        await player.waitForRoom((room) => room.status === 'playing', 'the match to start');
        // After a rematch the previous match's last update may still be the latest frame.
        await player.waitForMatch((match) => match.matchId === player.room.match?.id, 'the opening deal');
    }
}

/** Waits until every player's socket has heard the same match position. */
export async function waitForSameCommandCount(players) {
    await waitUntil(() => {
        const counts = new Set(players.map((player) => player.match?.commandCount));
        return counts.size === 1 && !counts.has(undefined);
    }, { message: 'every seat to see the same command count' });
}
