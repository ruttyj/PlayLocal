// End-to-end tests: `npm run e2e` from the repo root. Builds the web client, then each test
// starts its own real server (apps/server) on a free port with a temp DATA_DIR and drives 2-4
// phone-sized Chromium contexts against it. Not part of `npm test`.
//
//   E2E_SKIP_BUILD=1   reuse the last client build in e2e/.cache/web-dist
//   E2E_WORKERS=n      tests in parallel (default 2; each runs a server and several browsers)
import { defineConfig } from '@playwright/test';

export default defineConfig({
    testDir: './tests',
    globalSetup: './global-setup.js',
    outputDir: './.cache/test-results',
    // Whole matches are played by tapping, so a test takes a while.
    timeout: 5 * 60 * 1000,
    expect: { timeout: 10_000 },
    workers: Number(process.env.E2E_WORKERS || 2),
    fullyParallel: true,
    retries: 0,
    reporter: [['list'], ['html', { outputFolder: './.cache/report', open: 'never' }]],
    use: {
        browserName: 'chromium',
        actionTimeout: 15_000,
        trace: 'retain-on-failure',
        screenshot: 'only-on-failure',
    },
});
