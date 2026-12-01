import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { Controller } from './Controller.js';

/**
 * Serves the built web client from STATIC_DIR, with index.html for any other GET so client-side
 * routes (/room/ABCD...) load the app. Does nothing when the folder isn't there (the web client
 * isn't built yet, or it's served by Vite in development).
 */
export class StaticController extends Controller {
    #staticDir;
    #logger;

    constructor({ staticDir, logger }) {
        super();
        this.#staticDir = staticDir;
        this.#logger = logger;
    }

    routes(router) {
        const indexFile = path.join(this.#staticDir, 'index.html');
        if (!fs.existsSync(indexFile)) {
            this.#logger.warn(`No web client at ${this.#staticDir}; only the API is served`);
            return;
        }

        router.use(express.static(this.#staticDir, { index: 'index.html' }));
        // `root` keeps the dot-file check to the file's own name, so a STATIC_DIR inside a
        // dot-folder (e.g. a .claude worktree, or a user's dotted install path) still works.
        router.get('/{*path}', (req, res) => {
            res.sendFile('index.html', { root: this.#staticDir });
        });
    }
}
