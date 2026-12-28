import * as initial from './0001_initial.js';
import * as voice from './0002_voice.js';
import * as presets from './0003_presets.js';
import * as namesakePresets from './0004_namesake_presets.js';

// Every migration, oldest first. A static list because opening the database is synchronous and
// import() isn't. migrate.test.js checks it matches the NNNN_name.js files in this folder.

/** Builds `{ version, name, up }` from a file name like "0001_initial.js". */
function register(fileName, migrationModule) {
    const match = /^(\d{4})_(\w+)\.js$/.exec(fileName);
    return { version: Number(match[1]), name: match[2], up: migrationModule.up };
}

export const MIGRATIONS = [
    register('0001_initial.js', initial),
    register('0002_voice.js', voice),
    register('0003_presets.js', presets),
    register('0004_namesake_presets.js', namesakePresets),
];
