// The web client's build and dev server.
//   npm run dev -w @play/web     Vite on http://localhost:5173, with /api (HTTP and the realtime
//                                WebSocket) proxied to the Play server (PLAY_SERVER_URL, default
//                                http://localhost:7100), so cookies stay same-origin
//   npm run build -w @play/web   apps/web/dist, which the server serves from STATIC_DIR
import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const DEV_SERVER_PORT = 5173;
const serverUrl = process.env.PLAY_SERVER_URL || 'http://localhost:7100';

export default defineConfig({
    plugins: [react()],
    resolve: {
        alias: {
            '@': fileURLToPath(new URL('./src', import.meta.url)),
        },
    },
    server: {
        port: DEV_SERVER_PORT,
        // Reachable from a phone on the same network while developing.
        host: true,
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
