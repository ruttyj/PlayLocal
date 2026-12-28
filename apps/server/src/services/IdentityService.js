import { ERROR_CODE, HOST_COOKIE, IDENTITY_COOKIE, LIMITS, validateDisplayName } from '@play/protocol';
import { ActionError, badRequest } from '../domain/errors.js';
import { keyedHash, parseCookieHeader, safeEqual, sha256, sign, unsign } from '../lib/cookies.js';
import { newId, newToken } from '../lib/random.js';

// Guest identities. A guest picks a display name and gets a random token; the identity cookie
// holds "<playerId>.<token>" signed with the session secret, and the players table holds only the
// token's hash. So a refresh or a dropped connection finds the same player, and a forged or
// copied-and-edited cookie doesn't.
//
// The server host (whoever runs the launcher) proves it with the host token issued at boot. That
// sets a second cookie bound to both the player and the current host token, so it stops working
// when the server restarts with a new token.
//
// A guest continues on another device with a resume code: a one-time stand-in for their identity
// cookie. The codes live in memory only, since they hold the token the database never sees. The
// server host can make one for a guest who has no cookie left; that one gives them a new token.
//
// A caller is { playerId, displayName, isServerHost }.

// How often a player's last_seen is written, at most.
const LAST_SEEN_INTERVAL_MS = 60 * 1000;

export class IdentityService {
    #players;
    #sessionSecret;
    #hostToken;
    #now;
    #onSignInReplaced;
    // Map code -> { playerId, cookieValue, expiresAt }; cookieValue is null for a host-made code
    #resumeCodes = new Map();

    /**
     * `players` is the PlayerRepository; `now()` returns a Date. `onSignInReplaced(playerId)` is
     * called when a guest gets a new token: whatever they have open came in on the old one.
     */
    constructor({ players, sessionSecret, hostToken, now = () => new Date(), onSignInReplaced = () => {} }) {
        this.#players = players;
        this.#sessionSecret = sessionSecret;
        this.#hostToken = hostToken;
        this.#now = now;
        this.#onSignInReplaced = onSignInReplaced;
    }

    // --- Guests ---------------------------------------------------------

    /** Creates a guest. Returns { player, token }; the token goes into the identity cookie only. */
    register(rawDisplayName) {
        const displayName = this.#checkDisplayName(rawDisplayName);
        const token = newToken();
        const timestamp = this.#now().toISOString();

        const player = this.#players.insert({
            id: newId(),
            displayName,
            tokenHash: sha256(token),
            createdAt: timestamp,
            lastSeen: timestamp,
        });
        return { player, token };
    }

    /** Changes the guest's display name; returns the player. */
    rename(playerId, rawDisplayName) {
        const displayName = this.#checkDisplayName(rawDisplayName);
        return this.#players.update({ id: playerId }, { displayName });
    }

    // --- Cookies --------------------------------------------------------

    /** The identity cookie's value for this guest. */
    identityCookieValue(playerId, token) {
        return sign(this.#sessionSecret, `${playerId}.${token}`);
    }

    /** The host cookie's value for this player under the current host token. */
    hostCookieValue(playerId) {
        return keyedHash(this.#sessionSecret, `host:${this.#hostToken}:${playerId}`);
    }

    /** Whether `token` is the server's host token. */
    isHostToken(token) {
        return typeof token === 'string' && safeEqual(token, this.#hostToken);
    }

    /**
     * The caller a request's Cookie header identifies, or null: no cookie, a bad signature, an
     * unknown player or a token that doesn't match.
     */
    identify(cookieHeader) {
        const cookies = parseCookieHeader(cookieHeader);
        const player = this.#findPlayer(cookies.get(IDENTITY_COOKIE));
        if (!player) {
            return null;
        }

        this.#touch(player);
        const hostCookie = cookies.get(HOST_COOKIE);
        const isServerHost = hostCookie !== undefined && safeEqual(hostCookie, this.hostCookieValue(player.id));
        return { playerId: player.id, displayName: player.displayName, isServerHost };
    }

    // --- Resume codes ---------------------------------------------------

    /**
     * A new resume code for the guest that `cookieHeader` identified, replacing their last one. It
     * is "<playerId>.<random>": a device can tell whose code it is without spending it.
     */
    issueResumeCode(playerId, cookieHeader) {
        const cookieValue = parseCookieHeader(cookieHeader).get(IDENTITY_COOKIE);
        return this.#keepResumeCode(playerId, cookieValue, LIMITS.RESUME_CODE_LIFETIME_MS);
    }

    /**
     * A resume code the server host makes for a guest who lost their sign-in, replacing that guest's
     * last code. Their sign-in changes when the code is spent, not before, so an unused one does
     * nothing.
     */
    issueHostResumeCode(playerId) {
        if (!this.#players.get({ id: playerId })) {
            throw new ActionError(404, ERROR_CODE.PLAYER_NOT_FOUND, 'There is no such player');
        }
        return this.#keepResumeCode(playerId, null, LIMITS.HOST_RESUME_CODE_LIFETIME_MS);
    }

    /** Spends a resume code. Returns the identity cookie's value for the guest it stands for. */
    redeemResumeCode(code) {
        const resume = this.#resumeCodes.get(code);
        this.#resumeCodes.delete(code);
        if (!resume || resume.expiresAt <= this.#now().getTime()) {
            throw new ActionError(
                404,
                ERROR_CODE.NOT_FOUND,
                'That code has expired or was already used. Make a new one on your other device, or ask the host for a link.',
            );
        }

        if (resume.cookieValue === null) {
            return this.#replaceSignIn(resume.playerId);
        }
        return resume.cookieValue;
    }

    // --- Helpers --------------------------------------------------------

    /** Keeps a new resume code for the guest instead of the one they had. Returns the code. */
    #keepResumeCode(playerId, cookieValue, lifetimeMs) {
        this.#dropResumeCodes(playerId);

        const code = `${playerId}.${newToken()}`;
        this.#resumeCodes.set(code, { playerId, cookieValue, expiresAt: this.#now().getTime() + lifetimeMs });
        return code;
    }

    /**
     * Gives the guest a new token, since the database can't tell the one they had. Every cookie with
     * the old one stops working. Returns the new cookie's value.
     */
    #replaceSignIn(playerId) {
        const token = newToken();
        this.#players.update({ id: playerId }, { tokenHash: sha256(token) });
        this.#onSignInReplaced(playerId);
        return this.identityCookieValue(playerId, token);
    }

    /** Forgets this guest's resume code and every expired one, so the map stays small. */
    #dropResumeCodes(playerId) {
        const now = this.#now().getTime();
        for (const [code, resume] of this.#resumeCodes) {
            if (resume.playerId === playerId || resume.expiresAt <= now) {
                this.#resumeCodes.delete(code);
            }
        }
    }

    #checkDisplayName(rawDisplayName) {
        const checked = validateDisplayName(rawDisplayName);
        if (!checked.ok) {
            throw badRequest(checked.error.message);
        }
        return checked.value;
    }

    #findPlayer(cookieValue) {
        const payload = unsign(this.#sessionSecret, cookieValue);
        if (payload === null) {
            return null;
        }

        const [playerId, token] = payload.split('.');
        const player = this.#players.get({ id: playerId });
        if (!player || token === undefined) {
            return null;
        }
        if (!safeEqual(player.tokenHash, sha256(token))) {
            return null;
        }
        return player;
    }

    #touch(player) {
        const now = this.#now();
        const lastSeen = Date.parse(player.lastSeen);
        if (now.getTime() - lastSeen < LAST_SEEN_INTERVAL_MS) {
            return;
        }
        this.#players.update({ id: player.id }, { lastSeen: now.toISOString() });
    }
}
