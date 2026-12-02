// Where things are, from the e2e workspace.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const E2E_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const REPO_ROOT = path.resolve(E2E_ROOT, '..');

export const SERVER_ENTRY = path.join(REPO_ROOT, 'apps', 'server', 'src', 'index.js');

// The web client is built here (not apps/web/dist) so a test run never touches the app's own
// build output.
export const WEB_DIST = path.join(E2E_ROOT, '.cache', 'web-dist');
