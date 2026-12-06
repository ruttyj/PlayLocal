// One person at the table: a mobile browser context with its own cookie jar and one page, plus
// what their realtime socket last heard (the RoomView and this seat's MatchUpdate). Tests read
// legalMoves from those frames to choose a move, then make it by tapping the real UI.
import { expect } from '@playwright/test';

// A phone in portrait (iPhone 12-15 size).
export const MOBILE_CONTEXT = {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    // The tables shorten their card flights and playback when motion is reduced.
    reducedMotion: 'reduce',
    // The microphone for voice chat (the voice spec launches Chromium with a fake one).
    permissions: ['clipboard-read', 'clipboard-write', 'microphone'],
};

const WAIT_POLL_MS = 50;
const DEFAULT_WAIT_MS = 15_000;

function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Polls `check` until it returns something truthy; throws `message` after `timeout` ms. */
export async function waitUntil(check, { timeout = DEFAULT_WAIT_MS, message = 'condition' } = {}) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
        const value = check();
        if (value) {
            return value;
        }
        await delay(WAIT_POLL_MS);
    }
    throw new Error(`Timed out after ${timeout} ms waiting for ${message}`);
}

export class Player {
    /** The latest RoomView the socket delivered, or null. */
    room = null;
    /** The latest MatchUpdate for this seat, or null (none yet, or dropped by a resync). */
    match = null;
    /** True once the server said this player is out of the room (left, kicked, closed). */
    removed = false;
    /** How many times the socket has said welcome: one per (re)connect. */
    welcomes = 0;

    constructor({ name, context, page, server }) {
        this.name = name;
        this.context = context;
        this.page = page;
        this.server = server;
        page.on('websocket', (socket) => this.#listen(socket));
    }

    /** A fresh phone for `name`: its own context, so its own cookies. */
    static async open(browser, server, name) {
        const context = await browser.newContext({ ...MOBILE_CONTEXT, baseURL: server.origin });
        const page = await context.newPage();
        return new Player({ name, context, page, server });
    }

    async close() {
        await this.context.close();
    }

    #member() {
        return this.room?.members.find((candidate) => candidate.displayName === this.name) ?? null;
    }

    /** The room's id for this player (the platform's, not the game's). */
    get playerId() {
        return this.#member()?.playerId ?? null;
    }

    /** This player's seat: the id the games use for them in commands and views. */
    get seat() {
        return this.#member()?.seat ?? null;
    }

    get legalMoves() {
        return this.match?.legalMoves ?? [];
    }

    // --- Socket frames ----------------------------------------------------------

    #listen(socket) {
        if (!socket.url().endsWith('/api/realtime')) {
            return;
        }
        socket.on('framereceived', ({ payload }) => this.#onFrame(payload));
    }

    #onFrame(payload) {
        let message;
        try {
            message = JSON.parse(payload);
        } catch {
            return;
        }

        if (message.type === 'welcome') {
            this.welcomes += 1;
        } else if (message.type === 'room') {
            this.room = message.room;
        } else if (message.type === 'match') {
            this.match = message.match;
        } else if (message.type === 'resync') {
            this.match = null;
        } else if (message.type === 'removed') {
            this.removed = true;
        } else if (message.type === 'subscribed') {
            this.removed = false;
        }
    }

    // --- Taps -------------------------------------------------------------------

    button(name) {
        return this.page.getByRole('button', { name, exact: true });
    }

    async tapButton(name) {
        await this.button(name).tap();
    }

    // --- Identity and rooms -----------------------------------------------------

    /** Types a name into the name sheet and submits it with the sheet's button. */
    async submitName(submitLabel) {
        await this.page.getByLabel('Your name').fill(this.name);
        await this.tapButton(submitLabel);
        await expect(this.page.getByLabel('Your name')).toBeHidden();
    }

    /** The launcher's host link: name sheet ("You're hosting"), then the home screen. */
    async openHostLink() {
        await this.page.goto(this.server.hostLink);
        await this.submitName('Continue');
        await expect(this.page.getByText(`Playing as ${this.name}`)).toBeVisible();
        // The token is dropped from the address bar at once (kept in memory only).
        expect(this.page.url()).not.toContain('hostToken');
    }

    /** Taps "Host a room" on the home screen; returns the room code from the new URL. */
    async createRoom() {
        await this.tapButton('Host a room');
        await this.page.waitForURL(/\/r\/[A-Z0-9]+$/);
        await this.waitForLobby();
        return new URL(this.page.url()).pathname.split('/').pop();
    }

    /** Opens an invite link as a newcomer: the name sheet over the lobby, then the lobby. */
    async joinByLink(inviteUrl) {
        await this.page.goto(inviteUrl);
        await this.submitName('Take a seat');
        await this.waitForLobby();
    }

    async waitForLobby() {
        await expect(this.page.getByRole('region', { name: 'Players' })).toBeVisible();
        await waitUntil(() => this.room?.status === 'lobby' && this.playerId !== null, { message: `${this.name} to hear the lobby` });
    }

    /**
     * Opens the lobby's invite sheet. Returns { dialog, link } where `link` is the locator of the
     * link as shown; the sheet re-reads the server config as it opens, so assert on it with
     * toHaveText rather than reading it once.
     */
    async openInviteSheet() {
        await this.page.getByRole('button', { name: 'Invite friends' }).tap();
        const dialog = this.page.getByRole('dialog', { name: 'Invite friends' });
        await expect(dialog).toBeVisible();
        return { dialog, link: dialog.locator('.font-mono') };
    }

    async closeSheet(dialog) {
        await this.page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
    }

    // --- Waiting on the socket ----------------------------------------------------

    async waitForRoom(check, message) {
        return waitUntil(() => this.room && check(this.room), { message: `${this.name}: ${message}` });
    }

    async waitForMatch(check, message, timeout) {
        return waitUntil(() => this.match && check(this.match), { message: `${this.name}: ${message}`, timeout });
    }
}
