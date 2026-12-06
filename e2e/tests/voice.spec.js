// Voice chat between two phones: both join, connect peer to peer, then one mutes the other for
// themselves and the host mutes a guest for everyone. Chromium's fake microphone plays a beep,
// so there is real audio flowing between the two pages.
import { expect, test } from '../support/fixtures.js';
import { chooseGame, openRoom } from '../support/lobby.js';

test.use({
    launchOptions: {
        args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
    },
});

async function joinVoice(player) {
    await player.page.getByRole('button', { name: 'Join voice chat (mic on)' }).tap();
    await expect(player.page.getByRole('button', { name: 'Voice chat: mic on' })).toBeVisible();
}

async function openVoiceSheet(player) {
    await player.page.getByRole('button', { name: /^Voice chat:/ }).tap();
    const dialog = player.page.getByRole('dialog', { name: 'Voice chat' });
    await expect(dialog).toBeVisible();
    return dialog;
}

function personRow(dialog, name) {
    return dialog.getByRole('listitem').filter({ hasText: name });
}

/** Whether the page plays the other phone's voice: its one <audio>, and whether it's muted. */
async function remoteAudio(player) {
    const audio = player.page.locator('[data-testid="voice-audio"] audio');
    await expect(audio).toHaveCount(1);
    return audio.evaluate((element) => ({ isMuted: element.muted, hasStream: element.srcObject !== null }));
}

test('two phones talk; a local mute and a host mute silence the right voice', async ({ openPhone, server }) => {
    const { host, guests } = await openRoom(openPhone, server, { guestNames: ['Gus'] });
    const guest = guests[0];
    // PlayFlip has voice chat on by default.
    await chooseGame(host, 'playflip');
    await host.closeSheet(host.page.getByRole('dialog', { name: 'Choose a game' }));

    await joinVoice(host);
    await joinVoice(guest);
    await host.waitForRoom((room) => room.voice.participants.length === 2, 'both phones in voice');

    // Connected peer to peer: each sheet shows the other as in voice (or talking: the fake mic beeps).
    const guestSheet = await openVoiceSheet(guest);
    await expect(personRow(guestSheet, 'Hana')).toContainText(/In voice|Talking/, { timeout: 20_000 });
    expect(await remoteAudio(guest)).toEqual({ isMuted: false, hasStream: true });

    // The guest mutes the host on their own phone only.
    await personRow(guestSheet, 'Hana').getByRole('button', { name: 'Mute', exact: true }).tap();
    expect((await remoteAudio(guest)).isMuted).toBe(true);
    expect((await remoteAudio(host)).isMuted).toBe(false);
    await guest.closeSheet(guestSheet);

    // The host mutes the guest for everyone: the guest's button says so and the host stops hearing them.
    const hostSheet = await openVoiceSheet(host);
    await personRow(hostSheet, 'Gus').getByRole('button', { name: 'Mute for all' }).tap();
    await guest.waitForRoom((room) => room.members.some((member) => member.displayName === 'Gus' && member.voiceMuted), 'the host mute');
    await expect(guest.page.getByRole('button', { name: 'Voice chat: muted by the host' })).toBeVisible();
    await expect.poll(async () => (await remoteAudio(host)).isMuted).toBe(true);

    // Leaving voice takes the guest out of the room's voice list.
    await host.closeSheet(hostSheet);
    const sheetAgain = await openVoiceSheet(guest);
    await sheetAgain.getByRole('button', { name: 'Leave voice chat' }).tap();
    await host.waitForRoom((room) => room.voice.participants.length === 1, 'the guest leaving voice');
    await expect(guest.page.getByRole('button', { name: 'Join voice chat (mic on)' })).toBeVisible();
});
