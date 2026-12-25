// The web client's build and dev server.
//   npm run dev -w @play/web     Vite on http://localhost:5173, with /api (HTTP and the realtime
//                                WebSocket) proxied to the Play server (PLAY_SERVER_URL, default
//                                http://localhost:7100), so cookies stay same-origin
//   npm run build -w @play/web   apps/web/dist, which the server serves from STATIC_DIR
import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const DEV_SERVER_PORT = 5173;
// `npm run dev` from the repo root shares this server through a Cloudflare quick tunnel.
const TUNNEL_HOSTS = process.env.PLAY_DEV_TUNNEL ? ['.trycloudflare.com'] : [];

/** @param {string} relativePath  from this file */
function pathFromHere(relativePath) {
    return fileURLToPath(new URL(relativePath, import.meta.url));
}

const serverUrl = process.env.PLAY_SERVER_URL || 'http://localhost:7100';

export default defineConfig({
    plugins: [react()],
    resolve: {
        alias: {
            '@': pathFromHere('./src'),
        },
    },
    server: {
        port: DEV_SERVER_PORT,
        // Reachable from a phone on the same network while developing.
        host: true,
        allowedHosts: TUNNEL_HOSTS,
        // Only what the client is made of. The default is the whole repo, which would let anyone
        // who can reach this server read apps/server/data (the session secret, the database).
        fs: {
            allow: ['.', '../../packages', '../../games', '../../node_modules'].map(pathFromHere),
        },
        proxy: {
            '/api': {
                target: serverUrl,
                changeOrigin: false,
                ws: true,
            },
        },
    },
    build: {
        outDir: 'dist',
        emptyOutDir: true,
        sourcemap: false,
    },
    test: {
        environment: 'jsdom',
        setupFiles: ['./test/setup.js'],
        include: ['test/**/*.test.{js,jsx}'],
    },
});
