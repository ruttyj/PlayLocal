// Builds the launcher's page (src/renderer) into dist-renderer/, which src/main/main.js loads
// with loadFile:
//   npm run build           (production build)
//   npm run dev:renderer    (dev server; start Electron with
//                            PLAY_LAUNCHER_RENDERER_URL=http://localhost:5174)
import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// `npm run dev` (scripts/dev.mjs) picks another port when this one is taken.
const DEV_SERVER_PORT = Number(process.env.PLAY_LAUNCHER_PAGE_PORT) || 5174;

/** @param {string} relativePath  from this file */
function pathFromHere(relativePath) {
    return fileURLToPath(new URL(relativePath, import.meta.url));
}

// The CSP in index.html allows only the page's own scripts and styles. Vite's dev server needs
// an inline script (React Refresh), inline <style> tags (CSS hot reload) and a websocket (HMR),
// so in dev only those are added. Throws if index.html no longer has the directives it rewrites,
// rather than silently breaking dev mode.
const DEV_CSP_CHANGES = [
    ["script-src 'self'", "script-src 'self' 'unsafe-inline'"],
    ["style-src 'self'", "style-src 'self' 'unsafe-inline'"],
    ["connect-src 'self'", `connect-src 'self' ws://localhost:${DEV_SERVER_PORT}`],
];

function launcherDevCsp() {
    return {
        name: 'launcher-dev-csp',
        apply: 'serve',
        transformIndexHtml(html) {
            let relaxed = html;
            for (const [strict, devOnly] of DEV_CSP_CHANGES) {
                if (!relaxed.includes(strict)) {
                    throw new Error(`src/renderer/index.html: the CSP has no "${strict}" to relax for dev`);
                }
                relaxed = relaxed.replace(strict, devOnly);
            }
            return relaxed;
        },
    };
}

export default defineConfig({
    root: pathFromHere('./src/renderer'),
    // Relative asset URLs, because the built page is loaded from file://.
    base: './',
    publicDir: false,
    logLevel: 'warn',
    plugins: [react(), launcherDevCsp()],
    build: {
        outDir: pathFromHere('./dist-renderer'),
        emptyOutDir: true,
    },
    server: {
        port: DEV_SERVER_PORT,
        strictPort: true,
        // Only Electron on this machine loads it.
        host: 'localhost',
    },
});
