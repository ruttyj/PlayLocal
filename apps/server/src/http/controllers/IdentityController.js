import { ERROR_CODE, HOST_COOKIE, IDENTITY_COOKIE } from '@play/protocol';
import { ActionError } from '../../domain/errors.js';
import { serializeCookie } from '../../lib/cookies.js';
import { requireCaller } from '../middleware.js';
import { Controller } from './Controller.js';

// /api/identity: who the caller is, and becoming someone.
//   GET  /          the caller (IdentityView), or 401
//   POST /          { displayName, hostToken? }: a new guest (setting the identity cookie), or a
//                   new name for the current one; a valid hostToken also makes them the server host
//   POST /host      { hostToken }: the current guest becomes the server host; 403 for a wrong
//                   token, then 401 when there is no guest yet
//   POST /resume-code  { code }: a one-time code for continuing as the caller on another device
//   POST /resume    { code }: this device becomes the guest the code is for (setting the identity
//                   cookie); 404 when it has expired, was used or never existed

const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

function identityView(caller) {
    return { playerId: caller.playerId, displayName: caller.displayName, isServerHost: caller.isServerHost };
}

export class IdentityController extends Controller {
    #identities;
    #presets;
    #rateLimit;

    /**
     * `identities` is the IdentityService, `presets` the PresetService; `rateLimit` middleware
     * guards becoming someone.
     */
    constructor({ identities, presets, rateLimit }) {
        super();
        this.#identities = identities;
        this.#presets = presets;
        this.#rateLimit = rateLimit;
    }

    routes(router) {
        router.get('/', requireCaller, (req, res) => {
            res.json(identityView(req.caller));
        });
        router.post('/', this.#rateLimit, (req, res) => {
            // Checked before anything is saved, so a wrong token changes nothing.
            const hostToken = req.body?.hostToken;
            const isClaimingHost = hostToken !== undefined;
            if (isClaimingHost) {
                this.#requireHostToken(hostToken);
            }

            const caller = this.#saveGuest(req, res);
            if (isClaimingHost) {
                this.#setCookie(req, res, HOST_COOKIE, this.#identities.hostCookieValue(caller.playerId));
            }
            res.json(identityView({ ...caller, isServerHost: isClaimingHost || caller.isServerHost }));
        });
        // The token is checked before the caller, so a client landing on ?hostToken= learns in one
        // call whether the token is good (403 means drop it) and whether a name is still needed
        // (401: send it with POST / together with the display name instead).
        router.post('/host', this.#rateLimit, (req, res, next) => {
            this.#requireHostToken(req.body?.hostToken);
            next();
        }, requireCaller, (req, res) => {
            this.#setCookie(req, res, HOST_COOKIE, this.#identities.hostCookieValue(req.caller.playerId));
            res.json(identityView({ ...req.caller, isServerHost: true }));
        });
        router.post('/resume-code', this.#rateLimit, requireCaller, (req, res) => {
            res.json({ code: this.#identities.issueResumeCode(req.caller.playerId, req.headers.cookie) });
        });
        // Only the identity cookie: being the server host stays with the device that proved it.
        router.post('/resume', this.#rateLimit, (req, res) => {
            const cookieValue = this.#identities.redeemResumeCode(req.body?.code);
            this.#setCookie(req, res, IDENTITY_COOKIE, cookieValue);
            res.status(204).end();
        });
    }

    /** Renames the caller, or creates a guest and sets the identity cookie. Returns the caller. */
    #saveGuest(req, res) {
        const displayName = req.body?.displayName;
        if (req.caller) {
            const player = this.#identities.rename(req.caller.playerId, displayName);
            return { ...req.caller, displayName: player.displayName };
        }

        const { player, token } = this.#identities.register(displayName);
        this.#presets.copyFromNamesakes(player);
        this.#setCookie(req, res, IDENTITY_COOKIE, this.#identities.identityCookieValue(player.id, token));
        return { playerId: player.id, displayName: player.displayName, isServerHost: false };
    }

    #requireHostToken(hostToken) {
        if (!this.#identities.isHostToken(hostToken)) {
            throw new ActionError(403, ERROR_CODE.NOT_SERVER_HOST, 'That host token is not this server\'s');
        }
    }

    // Secure when the request came over https (through the tunnel, via trust proxy).
    #setCookie(req, res, name, value) {
        res.append('Set-Cookie', serializeCookie(name, value, { maxAgeSeconds: ONE_YEAR_SECONDS, secure: req.secure }));
    }
}
