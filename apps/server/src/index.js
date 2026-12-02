import { createServer } from './app.js';
import { loadConfig } from './config/config.js';

// The server's entry point: `npm start` in apps/server, or the desktop launcher forking this file
// with HOST, PORT, DATA_DIR, STATIC_DIR and HOST_TOKEN set.

/** address: the bound server.address(), { address, port }. */
function logStartup(config, { address, port }) {
    console.log(`Play server listening on ${address} port ${port}`);
    console.log(`Data: ${config.dataDir}`);
    if (config.sessionSecretGenerated) {
        console.log(`SESSION_SECRET is not set; using the one saved in ${config.dataDir}`);
    }
    // Only printed when the token was made up here: one the launcher passed in stays private.
    if (config.hostTokenGenerated) {
        console.log(`Host link: http://localhost:${port}/?hostToken=${config.hostToken}`);
    }
}

function installShutdownHandlers(instance) {
    let isShuttingDown = false;

    async function shutdown(signal) {
        if (isShuttingDown) {
            return;
        }
        isShuttingDown = true;

        console.log(`Received ${signal}, shutting down`);
        await instance.close();
        process.exit(0);
    }

    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
}

function main() {
    const config = loadConfig();
    const instance = createServer(config);

    instance.server.listen(config.port, config.host, () => {
        logStartup(config, instance.server.address());
    });
    installShutdownHandlers(instance);
}

main();
