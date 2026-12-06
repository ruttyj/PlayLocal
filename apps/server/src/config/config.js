import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LIMITS } from '@play/protocol';
import { toPublicOrigin } from '../lib/publicUrl.js';

// The server's settings, read once from environment variables at boot. A bad value throws, so the
// process fails at boot instead of on the first request.
//
//   HOST               address to listen on (default 127.0.0.1: only this PC and the tunnel,
//                      which dials loopback, can reach it; 0.0.0.0 also opens it to the LAN)
//   PORT               port to listen on (default 7100; 0 picks a free one)
//   DATA_DIR           where play.db, its backups and the session secret live (default apps/server/data)
//   STATIC_DIR         the built web client to serve (default apps/web/dist; skipped if missing)
//   SESSION_SECRET     signs the identity cookies; generated and saved in DATA_DIR when unset
//   HOST_TOKEN         proves the launcher's user is the server host; random per boot when unset
//   ALLOW_GUEST_ROOMS  whether any named guest may host (create) a room, wherever they play from
//                      (default true); false keeps room creation to the server host
//   TRUST_PROXY        Express "trust proxy" (default loopback: cloudflared, on this PC, is the
//                      only proxy, so its X-Forwarded-* are believed and nobody else's are)
//   STALE_ROOM_HOURS   idle hours before the sweep closes a room with nobody online (0 = never)
//   SNAPSHOT_EVERY     write a match snapshot every this many commands (default 50)
//   PUBLIC_URL         the URL players reach the server on, for invite links; the launcher sets
//                      it at runtime instead (PUT /api/host/public-url) once its tunnel is up
//   SHOW_EXAMPLE_GAMES true also hosts the core's example game (Climb); off by default
//   ROOM_CODE_LENGTH   characters in a new room's code, 4 to 8 (default 4); rooms that already
//                      exist keep their codes
//   REALTIME_RATE_LIMIT           WebSocket messages one socket may send per window (default 40)
//   REALTIME_RATE_WINDOW_SECONDS  that window, in seconds (default 10)
//   REALTIME_MAX_SOCKETS_PER_PLAYER   WebSockets one player may have open at once (default 5)
//   REALTIME_MAX_SOCKETS_PER_ADDRESS  WebSockets one address may have open at once (default 40)
//   VOICE_STUN_URLS    comma-separated stun: URLs voice chat finds routes with (default
//                      stun:stun.cloudflare.com:3478); "none" uses no STUN server at all
//   VOICE_TURN_URLS    comma-separated turn:/turns: URLs of a TURN relay, for phones that can't
//                      reach each other directly (cellular, strict NATs); unset means no relay.
//                      Needs either:
//   VOICE_TURN_SECRET      the relay's shared secret (coturn's static-auth-secret): each player
//                          gets their own credential, valid for 12 hours
//   VOICE_TURN_USERNAME    or a fixed username and credential from the TURN provider, handed
//   VOICE_TURN_CREDENTIAL  to every player as they are

// apps/server/, so relative defaults don't depend on the working directory.
const SERVER_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export const DATABASE_FILE = 'play.db';

const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = 7100;
const DEFAULT_TRUST_PROXY = 'loopback';
const DEFAULT_STALE_ROOM_HOURS = 24;
const DEFAULT_SNAPSHOT_EVERY = 50;
const DEFAULT_REALTIME_RATE_LIMIT = 40;
const DEFAULT_REALTIME_RATE_WINDOW_SECONDS = 10;
// A player rarely has more than a tab or two open; a table of friends may share one address.
const DEFAULT_MAX_SOCKETS_PER_PLAYER = 5;
const DEFAULT_MAX_SOCKETS_PER_ADDRESS = 40;
const HOUR_MS = 60 * 60 * 1000;
// The host already shares the server through Cloudflare, so its public STUN server is the default.
const DEFAULT_VOICE_STUN_URLS = ['stun:stun.cloudflare.com:3478'];

// --- Parsing helpers ----------------------------------------------------

const parsePort = (value) => {
    if (value === undefined || value === '') {
        return DEFAULT_PORT;
    }

    const port = Number(value);
    if (!Number.isInteger(port) || port < 0 || port > 65535) {
        throw new Error(`Invalid PORT: ${value}`);
    }
    return port;
};

// An IP address to listen on; unset gives loopback.
const parseHost = (value) => {
    const trimmed = (value || '').trim();
    if (trimmed === '') {
        return DEFAULT_HOST;
    }
    if (net.isIP(trimmed) === 0) {
        throw new Error(`Invalid HOST: "${value}" (expected an IP address such as 127.0.0.1 or 0.0.0.0)`);
    }
    return trimmed;
};

const TRUE_FLAG_VALUES = ['true', '1', 'yes', 'on'];
const FALSE_FLAG_VALUES = ['false', '0', 'no', 'off'];

// "true"/"1"/"yes"/"on" or "false"/"0"/"no"/"off" in any case; unset gives the default. Anything
// else throws, so a typo doesn't silently fall back to the default.
const parseFlag = (name, value, defaultValue) => {
    const normalised = (value || '').trim().toLowerCase();
    if (normalised === '') {
        return defaultValue;
    }
    if (TRUE_FLAG_VALUES.includes(normalised)) {
        return true;
    }
    if (FALSE_FLAG_VALUES.includes(normalised)) {
        return false;
    }
    throw new Error(`Invalid ${name}: "${value}" (expected true/false, 1/0, yes/no or on/off)`);
};

// A number of hours as milliseconds, where 0 means "off" (null).
const parseStaleRoomHours = (value) => {
    const trimmed = (value || '').trim();
    if (trimmed === '') {
        return DEFAULT_STALE_ROOM_HOURS * HOUR_MS;
    }

    const hours = Number(trimmed);
    if (!Number.isFinite(hours) || hours < 0) {
        throw new Error(`Invalid STALE_ROOM_HOURS: "${value}" (expected a number of hours, 0 to turn the sweep off)`);
    }
    if (hours === 0) {
        return null;
    }
    return hours * HOUR_MS;
};

// A whole number of at least 1; unset gives the default.
const parsePositiveInteger = (name, value, defaultValue) => {
    const trimmed = (value || '').trim();
    if (trimmed === '') {
        return defaultValue;
    }

    const number = Number(trimmed);
    if (!Number.isInteger(number) || number < 1) {
        throw new Error(`Invalid ${name}: "${value}" (expected a whole number of at least 1)`);
    }
    return number;
};

// A whole number within the protocol's room code lengths; unset gives the default.
const parseRoomCodeLength = (value) => {
    const trimmed = (value || '').trim();
    if (trimmed === '') {
        return LIMITS.ROOM_CODE_DEFAULT_LENGTH;
    }

    const length = Number(trimmed);
    const isInRange = Number.isInteger(length)
        && length >= LIMITS.ROOM_CODE_MIN_LENGTH
        && length <= LIMITS.ROOM_CODE_MAX_LENGTH;
    if (!isInRange) {
        throw new Error(
            `Invalid ROOM_CODE_LENGTH: "${value}" (expected a whole number from ${LIMITS.ROOM_CODE_MIN_LENGTH} to ${LIMITS.ROOM_CODE_MAX_LENGTH})`,
        );
    }
    return length;
};

// An absolute http(s) URL, kept as its origin; unset gives null.
const parsePublicUrl = (value) => {
    const trimmed = (value || '').trim();
    if (trimmed === '') {
        return null;
    }

    const origin = toPublicOrigin(trimmed);
    if (origin === null) {
        throw new Error(`Invalid PUBLIC_URL: "${value}" (expected an http or https URL)`);
    }
    return origin;
};

const parseRealtimeRateLimit = (env) => {
    const limit = parsePositiveInteger('REALTIME_RATE_LIMIT', env.REALTIME_RATE_LIMIT, DEFAULT_REALTIME_RATE_LIMIT);
    const windowSeconds = parsePositiveInteger(
        'REALTIME_RATE_WINDOW_SECONDS',
        env.REALTIME_RATE_WINDOW_SECONDS,
        DEFAULT_REALTIME_RATE_WINDOW_SECONDS,
    );
    return { limit, windowMs: windowSeconds * 1000 };
};

const parseRealtimeConnectionLimits = (env) => {
    return {
        perPlayer: parsePositiveInteger(
            'REALTIME_MAX_SOCKETS_PER_PLAYER',
            env.REALTIME_MAX_SOCKETS_PER_PLAYER,
            DEFAULT_MAX_SOCKETS_PER_PLAYER,
        ),
        perAddress: parsePositiveInteger(
            'REALTIME_MAX_SOCKETS_PER_ADDRESS',
            env.REALTIME_MAX_SOCKETS_PER_ADDRESS,
            DEFAULT_MAX_SOCKETS_PER_ADDRESS,
        ),
    };
};

// --- Voice chat ICE servers ---------------------------------------------

// "stun:a:3478, stun:b" -> ['stun:a:3478', 'stun:b']; every URL must use one of `schemes`.
const parseIceUrls = (name, value, schemes) => {
    const urls = [];
    for (const part of value.split(',')) {
        const url = part.trim();
        if (url === '') {
            continue;
        }
        const scheme = url.split(':')[0].toLowerCase();
        const hasAddress = url.length > scheme.length + 1;
        if (!schemes.includes(scheme) || !hasAddress) {
            throw new Error(`Invalid ${name}: "${url}" (expected ${schemes.map((each) => `${each}:`).join(' or ')} URLs)`);
        }
        urls.push(url);
    }
    return urls;
};

const parseStunUrls = (value) => {
    const trimmed = (value || '').trim();
    if (trimmed === '') {
        return DEFAULT_VOICE_STUN_URLS;
    }
    if (trimmed.toLowerCase() === 'none') {
        return [];
    }
    return parseIceUrls('VOICE_STUN_URLS', trimmed, ['stun', 'stuns']);
};

/**
 * The TURN relay: null when there is none, else { urls, secret } (short-lived credentials made
 * per player) or { urls, username, credential } (one fixed credential for everyone).
 */
const parseTurnRelay = (env) => {
    const urlsText = (env.VOICE_TURN_URLS || '').trim();
    const secret = (env.VOICE_TURN_SECRET || '').trim();
    const username = (env.VOICE_TURN_USERNAME || '').trim();
    const credential = (env.VOICE_TURN_CREDENTIAL || '').trim();
    if (urlsText === '') {
        if (secret !== '' || username !== '' || credential !== '') {
            throw new Error('VOICE_TURN_SECRET, VOICE_TURN_USERNAME and VOICE_TURN_CREDENTIAL need VOICE_TURN_URLS');
        }
        return null;
    }

    const urls = parseIceUrls('VOICE_TURN_URLS', urlsText, ['turn', 'turns']);
    if (secret !== '') {
        return { urls, secret };
    }
    if (username === '' || credential === '') {
        throw new Error('VOICE_TURN_URLS needs VOICE_TURN_SECRET, or both VOICE_TURN_USERNAME and VOICE_TURN_CREDENTIAL');
    }
    return { urls, username, credential };
};

const parseVoiceConfig = (env) => {
    return { stunUrls: parseStunUrls(env.VOICE_STUN_URLS), turn: parseTurnRelay(env) };
};

// Reads the session secret saved in DATA_DIR, creating it on first boot. Keeping it on disk means
// a restart doesn't sign everyone out.
const readOrCreateSessionSecret = (dataDir) => {
    const secretPath = path.join(dataDir, 'session-secret');
    if (fs.existsSync(secretPath)) {
        const saved = fs.readFileSync(secretPath, 'utf8').trim();
        if (saved !== '') {
            return saved;
        }
    }

    const secret = crypto.randomBytes(32).toString('hex');
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(secretPath, secret, { mode: 0o600 });
    return secret;
};

// A host token must be long enough that guessing it is hopeless.
const readHostToken = (value) => {
    const trimmed = (value || '').trim();
    if (trimmed === '') {
        return { hostToken: crypto.randomBytes(24).toString('base64url'), hostTokenGenerated: true };
    }
    if (trimmed.length < 16) {
        throw new Error('HOST_TOKEN must be at least 16 characters');
    }
    return { hostToken: trimmed, hostTokenGenerated: false };
};

// --- Loading ------------------------------------------------------------

/** The absolute DATA_DIR; a relative one is from apps/server/. Also used by the backup script. */
export function resolveDataDir(env) {
    return path.resolve(SERVER_ROOT, env.DATA_DIR || './data');
}

/** The server configuration from environment variables (see the top of this file). */
export function loadConfig(env = process.env) {
    const dataDir = resolveDataDir(env);

    const sessionSecretGenerated = !env.SESSION_SECRET;
    let sessionSecret = env.SESSION_SECRET;
    if (sessionSecretGenerated) {
        sessionSecret = readOrCreateSessionSecret(dataDir);
    }

    return {
        host: parseHost(env.HOST),
        port: parsePort(env.PORT),
        dataDir,
        staticDir: path.resolve(SERVER_ROOT, env.STATIC_DIR || '../web/dist'),
        sessionSecret,
        sessionSecretGenerated,
        ...readHostToken(env.HOST_TOKEN),
        allowGuestRooms: parseFlag('ALLOW_GUEST_ROOMS', env.ALLOW_GUEST_ROOMS, true),
        trustProxy: env.TRUST_PROXY || DEFAULT_TRUST_PROXY,
        staleRoomMaxIdleMs: parseStaleRoomHours(env.STALE_ROOM_HOURS),
        snapshotEvery: parsePositiveInteger('SNAPSHOT_EVERY', env.SNAPSHOT_EVERY, DEFAULT_SNAPSHOT_EVERY),
        publicUrl: parsePublicUrl(env.PUBLIC_URL),
        showExampleGames: parseFlag('SHOW_EXAMPLE_GAMES', env.SHOW_EXAMPLE_GAMES, false),
        roomCodeLength: parseRoomCodeLength(env.ROOM_CODE_LENGTH),
        realtimeRateLimit: parseRealtimeRateLimit(env),
        realtimeConnectionLimits: parseRealtimeConnectionLimits(env),
        voice: parseVoiceConfig(env),
    };
}
