import crypto from 'node:crypto';
import { ROOM_CODE_ALPHABET } from '@play/protocol';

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
 * A room code: `length` characters from ROOM_CODE_ALPHABET (30 of them). The server host picks
 * the length: 4 gives 30^4, about 810,000 codes, easy to type but guessable by someone who keeps
 * trying for a while; 8 gives about 6.5e11, which makes guessing hopeless.
 */
export function newRoomCode(length) {
    let code = '';
    for (let index = 0; index < length; index += 1) {
        code += ROOM_CODE_ALPHABET[crypto.randomInt(ROOM_CODE_ALPHABET.length)];
    }
    return code;
}
