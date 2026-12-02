import crypto from 'node:crypto';
import { LIMITS, ROOM_CODE_ALPHABET } from '@play/protocol';

// Random values the server hands out. All come from the operating system's secure generator,
// since tokens and room codes are what keep strangers out.

/** A new record id (a UUID). */
export function newId() {
    return crypto.randomUUID();
}

/** A secret for an identity cookie: 32 random bytes as base64url. */
export function newToken() {
    return crypto.randomBytes(32).toString('base64url');
}

/** A seed for a new match: 128 random bits, the key of the game's RNG. Never sent to a client. */
export function newSeed() {
    return crypto.randomBytes(16).toString('hex');
}

/**
 * A room code: ROOM_CODE_LENGTH characters from ROOM_CODE_ALPHABET. 30^8 is about 6.5e11 codes,
 * so guessing one of a handful of open rooms is hopeless.
 */
export function newRoomCode() {
    let code = '';
    for (let index = 0; index < LIMITS.ROOM_CODE_LENGTH; index += 1) {
        code += ROOM_CODE_ALPHABET[crypto.randomInt(ROOM_CODE_ALPHABET.length)];
    }
    return code;
}
