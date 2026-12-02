// The test fixtures: a real server per test (own port and data), and phones (browser contexts)
// that are closed when the test ends. The server's output is attached to a failing test.
import { test as base } from '@playwright/test';
import { Player } from './Player.js';
import { PlayServer } from './PlayServer.js';

export const test = base.extend({
    server: async ({}, use, testInfo) => {
        const server = await PlayServer.create();
        await server.start();
        await use(server);

        if (testInfo.status !== testInfo.expectedStatus) {
            await testInfo.attach('server.log', { body: server.log, contentType: 'text/plain' });
        }
        await server.dispose();
    },

    /** openPhone(name) -> a Player on its own mobile context. */
    openPhone: async ({ browser, server }, use) => {
        const opened = [];
        await use(async (name) => {
            const player = await Player.open(browser, server, name);
            opened.push(player);
            return player;
        });
        for (const player of opened) {
            await player.close();
        }
    },
});

export { expect } from '@playwright/test';
