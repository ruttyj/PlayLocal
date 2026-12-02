// Builds the web client once per run into e2e/.cache/web-dist, which every test's server serves
// as STATIC_DIR. E2E_SKIP_BUILD=1 reuses the last build (handy while writing tests).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { REPO_ROOT, WEB_DIST } from './support/paths.js';

export default function globalSetup() {
    const hasBuild = fs.existsSync(WEB_DIST);
    if (process.env.E2E_SKIP_BUILD === '1' && hasBuild) {
        return;
    }

    // shell: true so Windows finds npm.cmd.
    execFileSync('npm', ['run', 'build', '-w', '@play/web', '--', '--outDir', WEB_DIST, '--emptyOutDir', '--logLevel', 'warn'], {
        cwd: REPO_ROOT,
        stdio: 'inherit',
        shell: true,
    });
}
