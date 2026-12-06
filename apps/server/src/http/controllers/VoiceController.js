import crypto from 'node:crypto';
import { Controller } from './Controller.js';

// /api/voice: what a phone needs before joining voice chat.
//   GET /ice-servers   { iceServers }: RTCIceServer entries (protocol IceServerView) for the
//                      caller: the STUN servers, and the TURN relay when the host set one up

// How long a credential made from the TURN secret works. Long enough for a games night; a
// client fetches a fresh one each time it joins voice.
const TURN_CREDENTIAL_TTL_SECONDS = 12 * 60 * 60;

/**
 * A short-lived TURN credential in the "TURN REST API" scheme coturn's static-auth-secret
 * understands: the username is "<expiry unix seconds>:<playerId>" and the credential is the
 * base64 HMAC-SHA1 of that username under the shared secret. The secret itself never leaves
 * the server.
 */
export function turnCredentialFor({ secret, playerId, nowMs }) {
    const expiresAt = Math.floor(nowMs / 1000) + TURN_CREDENTIAL_TTL_SECONDS;
    const username = `${expiresAt}:${playerId}`;
    const credential = crypto.createHmac('sha1', secret).update(username).digest('base64');
    return { username, credential };
}

/** The RTCIceServer list for `playerId` from the voice config ({ stunUrls, turn }). */
export function iceServersFor(voiceConfig, playerId, nowMs) {
    const iceServers = [];
    if (voiceConfig.stunUrls.length > 0) {
        iceServers.push({ urls: [...voiceConfig.stunUrls] });
    }

    const { turn } = voiceConfig;
    if (turn === null) {
        return iceServers;
    }
    if (turn.secret) {
        const { username, credential } = turnCredentialFor({ secret: turn.secret, playerId, nowMs });
        iceServers.push({ urls: [...turn.urls], username, credential });
        return iceServers;
    }
    iceServers.push({ urls: [...turn.urls], username: turn.username, credential: turn.credential });
    return iceServers;
}

export class VoiceController extends Controller {
    #voiceConfig;
    #now;

    /** `voiceConfig` is config.voice; `now()` returns a Date. */
    constructor({ voiceConfig, now }) {
        super();
        this.#voiceConfig = voiceConfig;
        this.#now = now;
    }

    routes(router) {
        router.get('/ice-servers', (req, res) => {
            // Credentials are per player and expire, so nothing in between may keep a copy.
            res.set('Cache-Control', 'no-store');
            res.json({ iceServers: iceServersFor(this.#voiceConfig, req.caller.playerId, this.#now().getTime()) });
        });
    }
}
