// The README's screenshots: `npm run screenshots -w @play/e2e` (or `npm run screenshots` from
// the repo root). Plays real matches against a real server like the e2e tests, but stops partway
// through to photograph the tables, and writes the pictures to docs/images. Not part of `npm test`
// or `npm run e2e`.
//
// The launcher shot needs its page built first: `npm run build -w @play/desktop`.
import { defineConfig } from '@playwright/test';
import baseConfig from './playwright.config.js';

export default defineConfig({
    ...baseConfig,
    testDir: './screenshots',
    outputDir: './.cache/screenshot-results',
    workers: 1,
    reporter: [['list']],
});
