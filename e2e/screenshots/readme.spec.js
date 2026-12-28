// Takes the README's screenshots (docs/images). Each game is played through the real UI against
// a real server, as in tests/games.spec.js, and photographed partway through from the host's
// phone at a moment the host has a move to make. The launcher is its built page with a stand-in
// window.launcher, so no real tunnel is opened.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { expect, test as base } from '../support/fixtures.js';
import { autoplay, hasMoveToPlay } from '../support/autoplay.js';
import { GAME_NAMES, chooseGame, waitForMatchStart } from '../support/lobby.js';
import { MOBILE_CONTEXT, Player } from '../support/Player.js';
import { REPO_ROOT } from '../support/paths.js';
import * as playSkip from '../support/drivers/playskip.js';
import * as playDeal from '../support/drivers/playdeal.js';
import * as playFlip from '../support/drivers/playflip.js';

const IMAGES_DIR = path.join(REPO_ROOT, 'docs', 'images');
const LAUNCHER_DIST = path.join(REPO_ROOT, 'apps', 'desktop', 'dist-renderer');

// Phone pictures at 2x rather than the e2e tests' 3x keeps the PNGs a sensible size.
const SHOT_CONTEXT = { ...MOBILE_CONTEXT, deviceScaleFactor: 2 };
// The launcher's window size (apps/desktop/src/main/main.js).
const LAUNCHER_VIEWPORT = { width: 520, height: 760 };
// Lets the last card flight finish before a picture.
const SETTLE_MS = 2000;
// Toasts (sonner) cover the top of the table, so they are hidden for a picture.
const HIDE_TOASTS_CSS = '[data-sonner-toaster] { display: none !important; }';

// --- Fixtures --------------------------------------------------------------------------------

const test = base.extend({
    /** openShotPhone(name) -> a Player on a mobile context sized for screenshots. */
    openShotPhone: async ({ browser, server }, use) => {
        const opened = [];
        await use(async (name) => {
            const context = await browser.newContext({ ...SHOT_CONTEXT, baseURL: server.origin });
            const page = await context.newPage();
            const player = new Player({ name, context, page, server });
            opened.push(player);
            return player;
        });
        for (const player of opened) {
            await player.close();
        }
    },
});

// --- Helpers ---------------------------------------------------------------------------------

async function saveShot(page, fileName) {
    await page.addStyleTag({ content: HIDE_TOASTS_CSS });
    await page.waitForTimeout(SETTLE_MS);
    fs.mkdirSync(IMAGES_DIR, { recursive: true });
    await page.screenshot({ path: path.join(IMAGES_DIR, fileName) });
}

/**
 * The host in a new room with `guestNames` joined by the invite link. `onHome(host)` runs while
 * the host is still on the home screen. Returns { host, guests, players }.
 */
async function openTable(openShotPhone, server, guestNames, onHome = async () => {}) {
    const host = await openShotPhone('Hana');
    await host.openHostLink();
    await onHome(host);

    const code = await host.createRoom();
    const guests = [];
    for (const name of guestNames) {
        const guest = await openShotPhone(name);
        await guest.joinByLink(`${server.origin}/r/${code}`);
        guests.push(guest);
    }
    await host.waitForRoom((room) => room.members.length === guestNames.length + 1, 'everyone in the lobby');

    return { host, guests, players: [host, ...guests] };
}

/**
 * Switches the room to `gameId` with its default options, from the picker the host has open.
 * (chooseGame also shortens the match, which would end PlayDeal before its picture.)
 */
async function pickGame(host, picker, gameId) {
    const name = GAME_NAMES[gameId];
    await picker.getByRole('button', { name: new RegExp(`^${name}\\b`) }).tap();
    await host.waitForRoom((room) => room.gameId === gameId, `the room to switch to ${name}`);
    await picker.getByRole('button', { name: `Play ${name}` }).tap();
    await expect(picker).toBeHidden();
}

async function readyGuests(guests) {
    for (const guest of guests) {
        await guest.tapButton('Ready');
        await expect(guest.button('Not ready')).toBeVisible();
    }
}

async function startMatch({ host, players }) {
    await host.tapButton('Start');
    await waitForMatchStart(players);
}

/** Plays at least `minMoves`, then on until the host has a move (or the match ends). */
async function playUntilHostToMove({ host, players }, driver, minMoves) {
    await autoplay(players, driver, { maxMoves: minMoves });
    while (!hasMoveToPlay(host) && host.room.status === 'playing') {
        await autoplay(players, driver, { maxMoves: 1 });
    }
}

// --- Launcher stand-in -----------------------------------------------------------------------

const LAUNCHER_VALUES = {
    getState: {
        status: 'hosting',
        port: 4173,
        url: 'https://maple-otter-lantern-quartz.trycloudflare.com',
        previousUrl: null,
        error: null,
        retry: null,
        serverLog: [],
        tunnelLog: [],
    },
    getRooms: [
        {
            id: 'room-1',
            code: 'K7Q4BDMN',
            gameId: 'playdeal',
            gameName: 'PlayDeal',
            status: 'playing',
            players: 4,
            online: 4,
            members: [
                { playerId: 'p1', displayName: 'Hana', online: true },
                { playerId: 'p2', displayName: 'Gus', online: true },
                { playerId: 'p3', displayName: 'Ida', online: true },
                { playerId: 'p4', displayName: 'Jo', online: true },
            ],
            matchStatus: 'active',
        },
        {
            id: 'room-2',
            code: 'WX9RTPHC',
            gameId: 'playskip',
            gameName: 'PlaySkip',
            status: 'lobby',
            players: 2,
            online: 2,
            members: [
                { playerId: 'p5', displayName: 'Mia', online: true },
                { playerId: 'p6', displayName: 'Raf', online: true },
            ],
            matchStatus: null,
        },
        {
            id: 'room-3',
            code: 'F3JZVY8E',
            gameId: 'playflip',
            gameName: 'PlayFlip',
            status: 'finished',
            players: 3,
            online: 2,
            members: [
                { playerId: 'p7', displayName: 'Lea', online: true },
                { playerId: 'p8', displayName: 'Max', online: true },
                { playerId: 'p9', displayName: 'Sam', online: false },
            ],
            matchStatus: 'finished',
        },
    ],
};

/**
 * Runs in the page before its scripts: window.launcher answers each get with `values[name]`
 * (null when unset) and each subscription with a no-op unsubscribe.
 */
function installLauncherStandIn(values) {
    window.launcher = new Proxy({}, {
        get(_target, name) {
            const isSubscription = typeof name === 'string' && name.startsWith('on');
            if (isSubscription) {
                return () => () => {};
            }
            return () => Promise.resolve(values[name] ?? null);
        },
    });
}

const CONTENT_TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

/**
 * Serves the built launcher page over http: Chromium won't load module scripts from file://,
 * which Electron allows. Resolves with the started server.
 */
function serveLauncherPage() {
    const server = http.createServer((request, response) => {
        const urlPath = new URL(request.url, 'http://localhost').pathname;
        const relativePath = urlPath === '/' ? 'index.html' : urlPath.slice(1);
        const filePath = path.join(LAUNCHER_DIST, relativePath);
        const isInside = filePath.startsWith(LAUNCHER_DIST);
        if (!isInside || !fs.existsSync(filePath)) {
            response.writeHead(404).end();
            return;
        }
        const contentType = CONTENT_TYPES[path.extname(filePath)] ?? 'application/octet-stream';
        response.writeHead(200, { 'Content-Type': contentType });
        response.end(fs.readFileSync(filePath));
    });
    return new Promise((resolve) => {
        server.listen(0, '127.0.0.1', () => resolve(server));
    });
}

// --- Shots -----------------------------------------------------------------------------------

test('launcher: hosting with rooms open', async ({ browser }) => {
    expect(fs.existsSync(LAUNCHER_DIST), 'build the launcher page first: npm run build -w @play/desktop').toBe(true);
    const server = await serveLauncherPage();
    const context = await browser.newContext({ viewport: LAUNCHER_VIEWPORT, deviceScaleFactor: 2 });
    try {
        const page = await context.newPage();
        await page.addInitScript(installLauncherStandIn, LAUNCHER_VALUES);
        await page.goto(`http://127.0.0.1:${server.address().port}/`);
        await expect(page.getByRole('heading', { name: 'Open rooms' })).toBeVisible();
        await page.waitForTimeout(SETTLE_MS);
        fs.mkdirSync(IMAGES_DIR, { recursive: true });
        await page.screenshot({ path: path.join(IMAGES_DIR, 'launcher.png'), fullPage: true });
    } finally {
        await context.close();
        server.close();
    }
});

test('PlayDeal: home, game picker, lobby and table', async ({ openShotPhone, server }) => {
    const table = await openTable(openShotPhone, server, ['Gus', 'Ida'], async (host) => {
        await saveShot(host.page, 'home.png');
    });

    await table.host.page.getByRole('button', { name: 'Change game' }).tap();
    const picker = table.host.page.getByRole('dialog', { name: 'Choose a game' });
    await expect(picker).toBeVisible();
    await saveShot(table.host.page, 'game-picker.png');
    await pickGame(table.host, picker, 'playdeal');

    await readyGuests(table.guests);
    await saveShot(table.host.page, 'lobby.png');

    await startMatch(table);
    await playUntilHostToMove(table, playDeal, 45);
    await saveShot(table.host.page, 'playdeal.png');
});

test('PlaySkip: table and results', async ({ openShotPhone, server }) => {
    const table = await openTable(openShotPhone, server, ['Gus', 'Ida']);
    await chooseGame(table.host, 'playskip');
    await readyGuests(table.guests);
    await startMatch(table);

    await playUntilHostToMove(table, playSkip, 20);
    await saveShot(table.host.page, 'playskip.png');

    const result = await autoplay(table.players, playSkip);
    expect(result.finished).toBe(true);
    await expect(table.host.page.getByRole('list', { name: 'Ranking' })).toBeVisible();
    await saveShot(table.host.page, 'results.png');
});

test('PlayFlip: table', async ({ openShotPhone, server }) => {
    const table = await openTable(openShotPhone, server, ['Gus', 'Ida', 'Jo']);
    await chooseGame(table.host, 'playflip');
    await readyGuests(table.guests);
    await startMatch(table);

    await playUntilHostToMove(table, playFlip, 9);
    await saveShot(table.host.page, 'playflip.png');
});
