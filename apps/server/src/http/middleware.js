import { ERROR_CODE } from '@play/protocol';
import { ActionError } from '../domain/errors.js';
import { RateLimiter } from '../lib/RateLimiter.js';

// The middleware the routes share. Each is a small Express handler; HttpProvider puts them in
// order.

/** Sets req.caller from the identity cookie (null when there is none or it doesn't check out). */
export function createIdentify(identities) {
    return function identify(req, res, next) {
        req.caller = identities.identify(req.headers.cookie);
        next();
    };
}

/** 401 unless the request has a caller. */
export function requireCaller(req, res, next) {
    if (!req.caller) {
        res.status(401).json({ code: ERROR_CODE.UNAUTHENTICATED, message: 'Choose a name first' });
        return;
    }
    next();
}

/**
 * 403 unless the request carries the server's host token as `Authorization: Bearer <token>`.
 * For the launcher's own routes (/api/host): it holds the token but no cookies.
 */
export function createRequireHostToken(identities) {
    return function requireHostToken(req, res, next) {
        const header = req.headers.authorization ?? '';
        const bearerPrefix = 'Bearer ';
        let token = null;
        if (header.startsWith(bearerPrefix)) {
            token = header.slice(bearerPrefix.length).trim();
        }

        if (!identities.isHostToken(token)) {
            res.status(403).json({ code: ERROR_CODE.NOT_SERVER_HOST, message: 'This route needs the host token' });
            return;
        }
        next();
    };
}

/** At most `limit` requests per `windowMs` from one address, else 429. */
export function createRateLimit({ limit, windowMs, now }) {
    const limiter = new RateLimiter({ limit, windowMs, now });
    return function rateLimit(req, res, next) {
        if (!limiter.tryConsume(req.ip)) {
            res.status(429).json({ code: ERROR_CODE.RATE_LIMITED, message: 'Too many requests; try again shortly' });
            return;
        }
        next();
    };
}

/** 404 for any /api path no route took. */
export function apiNotFound(req, res) {
    res.status(404).json({ code: ERROR_CODE.NOT_FOUND, message: 'No such API route' });
}

/**
 * Turns errors into JSON responses: an ActionError into its status and body, the JSON parser's
 * errors into 400 or 413, and anything else into a logged 500 that reveals nothing.
 */
export function createErrorHandler(logger) {
    // Express knows an error handler by its four parameters, so `next` stays though unused.
    return function errorHandler(error, req, res, next) {
        if (error instanceof ActionError) {
            res.status(error.status).json(error.toBody());
            return;
        }
        if (error.type === 'entity.too.large') {
            res.status(413).json({ code: ERROR_CODE.PAYLOAD_TOO_LARGE, message: 'The request body is too large' });
            return;
        }
        if (error.type === 'entity.parse.failed') {
            res.status(400).json({ code: ERROR_CODE.BAD_REQUEST, message: 'The request body is not valid JSON' });
            return;
        }

        logger.error(`${req.method} ${req.path} failed`, error);
        res.status(500).json({ code: ERROR_CODE.INTERNAL, message: 'Something went wrong' });
    };
}
