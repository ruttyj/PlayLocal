import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import SqliteConnection from 'better-sqlite3';
import { DATABASE_FILE } from '../../src/config/config.js';
import { Database } from '../../src/database/Database.js';
import { runMigrations } from '../../src/database/migrate.js';
import { MIGRATIONS } from '../../src/database/migrations/index.js';
import { makeDataDir, removeDataDir } from '../support/serviceFixture.js';

const MIGRATIONS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src/database/migrations');

let dataDir;
afterEach(() => {
    if (dataDir) {
        removeDataDir(dataDir);
        dataDir = null;
    }
});

const tableNames = (connection) => {
    const rows = connection.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all();
    return rows.map((row) => row.name);
};

describe('migrations', () => {
    it('lists every NNNN_name.js file in the folder, in order', () => {
        const files = fs.readdirSync(MIGRATIONS_DIR).filter((file) => /^\d{4}_\w+\.js$/.test(file)).sort();
        const listed = MIGRATIONS.map((migration) => `${String(migration.version).padStart(4, '0')}_${migration.name}.js`);
        assert.deepEqual(listed, files);
    });

    it('creates the plan\'s tables in WAL mode and records the version', () => {
        dataDir = makeDataDir();
        const database = Database.open(dataDir);

        assert.deepEqual(tableNames(database.connection), [
            'match_commands', 'match_snapshots', 'matches', 'players', 'room_members', 'rooms', 'schema_migrations', 'stats',
        ]);
        assert.equal(database.connection.pragma('journal_mode', { simple: true }), 'wal');
        assert.equal(database.connection.pragma('foreign_keys', { simple: true }), 1);
        database.close();
    });

    it('runs nothing the second time', () => {
        const connection = new SqliteConnection(':memory:');
        assert.deepEqual(runMigrations(connection, MIGRATIONS), [1]);
        assert.deepEqual(runMigrations(connection, MIGRATIONS), []);
        connection.close();
    });

    it('refuses a database from a newer server', () => {
        const connection = new SqliteConnection(':memory:');
        runMigrations(connection, MIGRATIONS);
        connection.prepare('INSERT INTO schema_migrations VALUES (99, ?, ?)').run('future', new Date().toISOString());

        assert.throws(() => runMigrations(connection, MIGRATIONS), /newer Play server/);
        connection.close();
    });

    it('rolls back a failing migration and the ones after it', () => {
        const connection = new SqliteConnection(':memory:');
        const failing = [
            ...MIGRATIONS,
            { version: 2, name: 'broken', up: (db) => db.exec('CREATE TABLE half (id TEXT); SELECT * FROM missing;') },
            { version: 3, name: 'after', up: (db) => db.exec('CREATE TABLE after_table (id TEXT)') },
        ];

        assert.throws(() => runMigrations(connection, failing));
        assert.ok(!tableNames(connection).includes('half'));
        assert.ok(!tableNames(connection).includes('after_table'));
        connection.close();
    });

    it('backs up a database holding data before migrating it', () => {
        dataDir = makeDataDir();
        Database.open(dataDir).close();
        const connection = new SqliteConnection(path.join(dataDir, DATABASE_FILE));
        connection.prepare("INSERT INTO players VALUES ('p1', 'Sam', 'hash', 'now', 'now')").run();

        const next = [...MIGRATIONS, { version: 2, name: 'next', up: (db) => db.exec('CREATE TABLE extra (id TEXT)') }];
        runMigrations(connection, next, { snapshotDir: path.join(dataDir, 'backups') });
        connection.close();

        const backups = fs.readdirSync(path.join(dataDir, 'backups'));
        assert.equal(backups.length, 1);
        assert.match(backups[0], /^pre-migration-1-to-2-/);
    });
});
