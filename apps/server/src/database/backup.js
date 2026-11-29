import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import SqliteConnection from 'better-sqlite3';
import { DATABASE_FILE, resolveDataDir } from '../config/config.js';

// Copies of the database. `npm run backup` (this file run directly) takes one by hand, and the
// migration runner takes one before it changes the schema of a database holding data.

/** Where both kinds of copy go: DATA_DIR/backups. */
export function backupsDir(dataDir) {
    return path.join(dataDir, 'backups');
}

/** A Date as text safe in a file name on every OS: "2026-01-02T03:04:05.678Z" -> "2026-01-02T03-04-05-678Z". */
export function fileTimestamp(date) {
    return date.toISOString().replace(/[:.]/g, '-');
}

/**
 * Writes a copy of the open connection `db` to `destination` in one synchronous statement, for
 * callers that can't await (the migration runner). The file must not exist yet.
 */
export function snapshotDatabase(db, destination) {
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    db.prepare('VACUUM INTO ?').run(destination);
}

/**
 * Copies DATA_DIR/play.db to DATA_DIR/backups/play-<timestamp>.db with SQLite's online backup,
 * which is safe while the server is running. Returns the copy's path.
 */
export async function backupDatabase(dataDir, { now = () => new Date() } = {}) {
    const source = path.join(dataDir, DATABASE_FILE);
    if (!fs.existsSync(source)) {
        throw new Error(`No database at ${source}`);
    }

    const destination = path.join(backupsDir(dataDir), `play-${fileTimestamp(now())}.db`);
    fs.mkdirSync(path.dirname(destination), { recursive: true });

    const db = new SqliteConnection(source, { fileMustExist: true });
    try {
        await db.backup(destination);
    } finally {
        db.close();
    }
    return destination;
}

// --- Command line -------------------------------------------------------

async function main() {
    try {
        const destination = await backupDatabase(resolveDataDir(process.env));
        console.log(`Backup written to ${destination}`);
    } catch (error) {
        console.error(`Backup failed: ${error.message}`);
        process.exitCode = 1;
    }
}

const isRunDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isRunDirectly) {
    await main();
}
