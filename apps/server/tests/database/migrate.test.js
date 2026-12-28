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

// Test migrations go after the real ones, whichever version those have reached.
const LATEST_VERSION = MIGRATIONS.at(-1).version;
const ALL_VERSIONS = MIGRATIONS.map((migration) => migration.version);

const columnNames = (connection, table) => {
    return connection.prepare(`PRAGMA table_info(${table})`).all().map((column) => column.name);
};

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
            'match_commands', 'match_snapshots', 'matches', 'players', 'presets', 'room_members', 'rooms', 'schema_migrations', 'stats',
        ]);
        assert.equal(database.connection.pragma('journal_mode', { simple: true }), 'wal');
        assert.equal(database.connection.pragma('foreign_keys', { simple: true }), 1);
        database.close();
    });

    it('runs nothing the second time', () => {
        const connection = new SqliteConnection(':memory:');
        assert.deepEqual(runMigrations(connection, MIGRATIONS), ALL_VERSIONS);
        assert.deepEqual(runMigrations(connection, MIGRATIONS), []);
        connection.close();
    });

    it('adds the voice chat columns: a room\'s choice and a member\'s host mute', () => {
        const connection = new SqliteConnection(':memory:');
        runMigrations(connection, MIGRATIONS);
        assert.ok(columnNames(connection, 'rooms').includes('voice_enabled'));
        assert.ok(columnNames(connection, 'room_members').includes('voice_muted'));
        connection.close();
    });

    it('gives guests the presets of their namesakes, and changes none there are', () => {
        const connection = new SqliteConnection(':memory:');
        runMigrations(connection, MIGRATIONS.filter((migration) => migration.version <= 3));
        const addPlayer = connection.prepare("INSERT INTO players VALUES (?, ?, 'hash', '', ?)");
        addPlayer.run('first', 'Jordan', '2026-01-01');
        addPlayer.run('second', 'Jordan', '2026-01-02');
        addPlayer.run('third', 'jordan', '2026-01-03');
        addPlayer.run('other', 'Janice', '2026-01-04');
        const addPreset = connection.prepare("INSERT INTO presets VALUES (?, ?, 'playskip', ?, ?)");
        addPreset.run('a', 'first', 'Wilds', '{"deck":{"WILD":18}}');
        addPreset.run('b', 'first', 'Same', '{"stepCards":false}');
        addPreset.run('c', 'second', 'Same', '{"stepCards":true}');

        runMigrations(connection, MIGRATIONS);

        const presetsOf = (playerId) => {
            const rows = connection.prepare('SELECT name, options_json FROM presets WHERE player_id = ? ORDER BY name').raw().all(playerId);
            return Object.fromEntries(rows);
        };
        assert.deepEqual(presetsOf('first'), { Same: '{"stepCards":false}', Wilds: '{"deck":{"WILD":18}}' });
        assert.deepEqual(presetsOf('second'), { Same: '{"stepCards":true}', Wilds: '{"deck":{"WILD":18}}' });
        assert.deepEqual(presetsOf('third'), presetsOf('second'));
        assert.deepEqual(presetsOf('other'), {});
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
            { version: LATEST_VERSION + 1, name: 'broken', up: (db) => db.exec('CREATE TABLE half (id TEXT); SELECT * FROM missing;') },
            { version: LATEST_VERSION + 2, name: 'after', up: (db) => db.exec('CREATE TABLE after_table (id TEXT)') },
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

        const nextVersion = LATEST_VERSION + 1;
        const next = [...MIGRATIONS, { version: nextVersion, name: 'next', up: (db) => db.exec('CREATE TABLE extra (id TEXT)') }];
        runMigrations(connection, next, { snapshotDir: path.join(dataDir, 'backups') });
        connection.close();

        const backups = fs.readdirSync(path.join(dataDir, 'backups'));
        assert.equal(backups.length, 1);
        assert.match(backups[0], new RegExp(`^pre-migration-${LATEST_VERSION}-to-${nextVersion}-`));
    });
});
