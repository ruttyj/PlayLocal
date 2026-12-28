import { CLIENT_MESSAGE, ERROR_CODE, LIMITS, ROOM_ACTION, ROOM_CODE_ALPHABET } from './constants.js';

// Runtime checks for everything a client sends. The server runs them on every input; the web
// client can run the same ones before sending. Each returns a Checked result:
//
// @typedef {{ok: true, value: *} | {ok: false, error: {code: string, message: string}}} Checked
//
// `value` is the input cleaned up (trimmed, upper-cased, stripped of nothing it needs). Nothing
// here throws for bad input.

// --- Results ------------------------------------------------------------

const accept = (value) => {
    return { ok: true, value };
};

const refuse = (message) => {
    return { ok: false, error: { code: ERROR_CODE.BAD_REQUEST, message } };
};

// --- Shapes -------------------------------------------------------------

// A plain {...} object: not null, not an array, not a class instance.
export const isPlainObject = (value) => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return false;
    }
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
};

// Type names look like identifiers: "playCard", "end_turn". Nothing that could be a path or HTML.
const TYPE_NAME = /^[A-Za-z][A-Za-z0-9_]*$/;

const isTypeName = (value) => {
    return typeof value === 'string'
        && value.length <= LIMITS.MAX_TYPE_LENGTH
        && TYPE_NAME.test(value);
};

// A requestId the client chose, echoed back in the reply.
const isRequestId = (value) => {
    return typeof value === 'string'
        && value.length >= 1
        && value.length <= LIMITS.MAX_REQUEST_ID_LENGTH;
};

const isId = (value) => {
    return typeof value === 'string' && value.length >= 1 && value.length <= 64;
};

// Control characters (newlines, tabs, NUL, bidi overrides) don't belong in a display name.
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f‎‏‪-‮⁦-⁩]/;

// --- Display names and room codes ---------------------------------------

// A short name a person typed, tidied: `label` names it in the refusals.
const checkName = (raw, label, { min, max }) => {
    if (typeof raw !== 'string') {
        return refuse(`${label} is text`);
    }

    const name = raw.trim().replace(/\s+/g, ' ');
    if (name.length < min || name.length > max) {
        return refuse(`${label} is ${min} to ${max} characters`);
    }
    if (CONTROL_CHARACTERS.test(name)) {
        return refuse(`${label} can't contain control characters`);
    }
    return accept(name);
};

// "  Sam   Smith " -> "Sam Smith". 1 to DISPLAY_NAME_MAX characters, no control characters.
export const validateDisplayName = (raw) => {
    return checkName(raw, 'A display name', { min: LIMITS.DISPLAY_NAME_MIN, max: LIMITS.DISPLAY_NAME_MAX });
};

// " abcd-efgh " -> "ABCDEFGH". Dashes and spaces are ignored so a code can be shown in groups.
export const validateRoomCode = (raw) => {
    if (typeof raw !== 'string') {
        return refuse('A room code is text');
    }

    const code = raw.toUpperCase().replace(/[\s-]/g, '');
    const isTooShort = code.length < LIMITS.ROOM_CODE_MIN_LENGTH;
    const isTooLong = code.length > LIMITS.ROOM_CODE_MAX_LENGTH;
    if (isTooShort || isTooLong) {
        return refuse(`A room code is ${LIMITS.ROOM_CODE_MIN_LENGTH} to ${LIMITS.ROOM_CODE_MAX_LENGTH} characters`);
    }
    for (const character of code) {
        if (!ROOM_CODE_ALPHABET.includes(character)) {
            return refuse('That is not a room code');
        }
    }
    return accept(code);
};

// --- Game commands ------------------------------------------------------

// Whether `value` is JSON data no deeper than `depthLeft`: strings, finite numbers, booleans,
// null, arrays and plain objects. Refuses functions, undefined, NaN, Infinity and class instances.
const isJsonData = (value, depthLeft) => {
    if (value === null || typeof value === 'string' || typeof value === 'boolean') {
        return true;
    }
    if (typeof value === 'number') {
        return Number.isFinite(value);
    }
    if (depthLeft === 0) {
        return false;
    }

    let children;
    if (Array.isArray(value)) {
        children = value;
    } else if (isPlainObject(value)) {
        children = Object.values(value);
    } else {
        return false;
    }

    for (const child of children) {
        if (!isJsonData(child, depthLeft - 1)) {
            return false;
        }
    }
    return true;
};

// A game command from a client: { type, ...fields }. The server sets `playerId` itself, so a
// client that sends one is refused rather than silently corrected. The game's guards still check
// every field; this only makes sure the command is small, plain JSON with a sensible type.
export const validateGameCommand = (command) => {
    if (!isPlainObject(command)) {
        return refuse('A command is an object');
    }
    if (!isTypeName(command.type)) {
        return refuse('A command needs a type: a name of letters, digits and _');
    }
    if (Object.hasOwn(command, 'playerId')) {
        return refuse('A command must not carry a playerId: the server sets it');
    }
    if (!isJsonData(command, LIMITS.MAX_COMMAND_DEPTH)) {
        return refuse(`A command is plain JSON, nested at most ${LIMITS.MAX_COMMAND_DEPTH} deep`);
    }

    const size = new TextEncoder().encode(JSON.stringify(command)).length;
    if (size > LIMITS.MAX_COMMAND_BYTES) {
        return refuse(`A command is at most ${LIMITS.MAX_COMMAND_BYTES} bytes`);
    }
    return accept(structuredClone(command));
};

// --- Room action bodies -------------------------------------------------

const emptyBody = () => {
    return accept({});
};

const checkKickBody = (body) => {
    if (!isId(body.playerId)) {
        return refuse('kick needs the playerId to remove');
    }
    return accept({ playerId: body.playerId });
};

const checkSetGameBody = (body) => {
    if (!isId(body.gameId)) {
        return refuse('setGame needs a gameId');
    }
    return accept({ gameId: body.gameId });
};

// Whether every number anywhere in `value` (JSON data) is a whole number no bigger than
// LIMITS.MAX_OPTION_NUMBER either way. No game option needs more, and a game that forgets an
// upper bound then can't be handed 1e300 to loop over.
const hasOnlySmallWholeNumbers = (value) => {
    if (typeof value === 'number') {
        return Number.isInteger(value) && Math.abs(value) <= LIMITS.MAX_OPTION_NUMBER;
    }
    if (value === null || typeof value !== 'object') {
        return true;
    }

    for (const child of Object.values(value)) {
        if (!hasOnlySmallWholeNumbers(child)) {
            return false;
        }
    }
    return true;
};

// The values are the game's to check (definition.validateOptions); here only the shape, and
// that the numbers are sensible.
const checkSetOptionsBody = (body) => {
    if (!isPlainObject(body.options) || !isJsonData(body.options, 3)) {
        return refuse('setOptions needs options: an object of plain values');
    }
    if (!hasOnlySmallWholeNumbers(body.options)) {
        return refuse(`Option numbers are whole numbers up to ${LIMITS.MAX_OPTION_NUMBER}`);
    }
    return accept({ options: structuredClone(body.options) });
};

const checkReadyBody = (body) => {
    if (typeof body.ready !== 'boolean') {
        return refuse('ready needs ready: true or false');
    }
    return accept({ ready: body.ready });
};

const checkJoinBody = (body) => {
    const code = validateRoomCode(body.code);
    if (!code.ok) {
        return code;
    }
    return accept({ code: code.value });
};

const checkTakeSeatBody = (body) => {
    const code = validateRoomCode(body.code);
    if (!code.ok) {
        return code;
    }

    const isSeat = Number.isInteger(body.seat) && body.seat >= 1 && body.seat <= LIMITS.ROOM_MAX_MEMBERS;
    if (!isSeat) {
        return refuse(`A seat is a whole number from 1 to ${LIMITS.ROOM_MAX_MEMBERS}`);
    }
    return accept({ code: code.value, seat: body.seat });
};

// gameId and options are both optional: the server picks its first game and its defaults.
const checkCreateBody = (body) => {
    const value = {};
    if (body.gameId !== undefined) {
        if (!isId(body.gameId)) {
            return refuse('gameId is a game id');
        }
        value.gameId = body.gameId;
    }
    if (body.options !== undefined) {
        const options = checkSetOptionsBody(body);
        if (!options.ok) {
            return options;
        }
        value.options = options.value.options;
    }
    return accept(value);
};

const checkCommandBody = (body) => {
    const command = validateGameCommand(body.command);
    if (!command.ok) {
        return command;
    }
    return accept({ command: command.value });
};

// enabled: true or false sets voice chat on or off; null follows the game's default.
const checkSetVoiceBody = (body) => {
    const isChoice = body.enabled === true || body.enabled === false || body.enabled === null;
    if (!isChoice) {
        return refuse('setVoice needs enabled: true, false or null');
    }
    return accept({ enabled: body.enabled });
};

const checkVoiceMuteBody = (body) => {
    if (!isId(body.playerId)) {
        return refuse('A voice mute needs the playerId to mute or unmute');
    }
    return accept({ playerId: body.playerId });
};

const BODY_CHECKS = new Map([
    [ROOM_ACTION.CREATE, checkCreateBody],
    [ROOM_ACTION.JOIN, checkJoinBody],
    [ROOM_ACTION.TAKE_SEAT, checkTakeSeatBody],
    [ROOM_ACTION.LEAVE, emptyBody],
    [ROOM_ACTION.KICK, checkKickBody],
    [ROOM_ACTION.SET_GAME, checkSetGameBody],
    [ROOM_ACTION.SET_OPTIONS, checkSetOptionsBody],
    [ROOM_ACTION.READY, checkReadyBody],
    [ROOM_ACTION.START, emptyBody],
    [ROOM_ACTION.REMATCH, emptyBody],
    [ROOM_ACTION.RETURN_TO_LOBBY, emptyBody],
    [ROOM_ACTION.COMMAND, checkCommandBody],
    [ROOM_ACTION.SET_VOICE, checkSetVoiceBody],
    [ROOM_ACTION.VOICE_MUTE, checkVoiceMuteBody],
    [ROOM_ACTION.VOICE_UNMUTE, checkVoiceMuteBody],
]);

const checkPresetName = (raw) => checkName(raw, 'A preset name', { min: 1, max: LIMITS.PRESET_NAME_MAX });

// A preset to save: { name, options }. The options are checked like setOptions'; the game then
// checks their values.
export const validatePreset = (body) => {
    if (!isPlainObject(body)) {
        return refuse('A preset is an object');
    }
    const name = checkPresetName(body.name);
    if (!name.ok) {
        return name;
    }
    const options = checkSetOptionsBody(body);
    if (!options.ok) {
        return options;
    }
    return accept({ name: name.value, options: options.value.options });
};

// Changes to a saved preset: { name?, options? }, checked like a new one. A field that is left out
// is left out of the result too, so a rename can't put back options changed on another device.
export const validatePresetChanges = (body) => {
    if (!isPlainObject(body)) {
        return refuse('A preset is an object');
    }

    const changes = {};
    if (body.name !== undefined) {
        const name = checkPresetName(body.name);
        if (!name.ok) {
            return name;
        }
        changes.name = name.value;
    }
    if (body.options !== undefined) {
        const options = checkSetOptionsBody(body);
        if (!options.ok) {
            return options;
        }
        changes.options = options.value.options;
    }
    return accept(changes);
};

// The body of room action `name`, checked and reduced to the fields the action reads. A missing
// body counts as {}. An unknown name is refused with UNKNOWN_ACTION.
export const validateActionBody = (name, body = {}) => {
    const check = BODY_CHECKS.get(name);
    if (!check) {
        return { ok: false, error: { code: ERROR_CODE.UNKNOWN_ACTION, message: `There is no room action "${name}"` } };
    }
    if (!isPlainObject(body)) {
        return refuse('An action body is an object');
    }
    return check(body);
};

// --- Realtime client messages -------------------------------------------

const checkSubscribe = (message) => {
    if (!isId(message.roomId)) {
        return refuse('subscribe needs a roomId');
    }

    const value = { type: message.type, roomId: message.roomId, epoch: null, lastSeq: null };
    const hasPosition = message.epoch !== undefined || message.lastSeq !== undefined;
    if (hasPosition) {
        const isEpoch = typeof message.epoch === 'string' && message.epoch.length <= 64;
        const isSeq = Number.isInteger(message.lastSeq) && message.lastSeq >= 0;
        if (!isEpoch || !isSeq) {
            return refuse('subscribe takes epoch (text) and lastSeq (a whole number) together');
        }
        value.epoch = message.epoch;
        value.lastSeq = message.lastSeq;
    }
    return accept(value);
};

const checkUnsubscribe = (message) => {
    if (!isId(message.roomId)) {
        return refuse('unsubscribe needs a roomId');
    }
    return accept({ type: message.type, roomId: message.roomId });
};

const checkAction = (message) => {
    if (!isRequestId(message.requestId)) {
        return refuse('action needs a requestId');
    }
    if (!isId(message.roomId)) {
        return refuse('action needs a roomId');
    }
    if (!isTypeName(message.name)) {
        return refuse('action needs a name');
    }

    const body = validateActionBody(message.name, message.body);
    if (!body.ok) {
        return body;
    }
    return accept({ type: message.type, requestId: message.requestId, roomId: message.roomId, name: message.name, body: body.value });
};

const checkCommand = (message) => {
    if (!isRequestId(message.requestId)) {
        return refuse('command needs a requestId');
    }
    if (!isId(message.roomId)) {
        return refuse('command needs a roomId');
    }

    const command = validateGameCommand(message.command);
    if (!command.ok) {
        return command;
    }
    return accept({ type: message.type, requestId: message.requestId, roomId: message.roomId, command: command.value });
};

const checkVoiceJoin = (message) => {
    if (!isRequestId(message.requestId)) {
        return refuse('voiceJoin needs a requestId');
    }
    if (!isId(message.roomId)) {
        return refuse('voiceJoin needs a roomId');
    }
    return accept({ type: message.type, requestId: message.requestId, roomId: message.roomId });
};

const checkVoiceLeave = (message) => {
    if (!isId(message.roomId)) {
        return refuse('voiceLeave needs a roomId');
    }
    return accept({ type: message.type, roomId: message.roomId });
};

const VOICE_SIGNAL_KINDS = ['offer', 'answer'];

// { kind: 'offer' | 'answer', sdp }: a whole session description, candidates included.
const isVoiceSignal = (signal) => {
    return isPlainObject(signal)
        && VOICE_SIGNAL_KINDS.includes(signal.kind)
        && typeof signal.sdp === 'string'
        && signal.sdp.length >= 1
        && signal.sdp.length <= LIMITS.MAX_VOICE_SDP_LENGTH;
};

const checkVoiceSignal = (message) => {
    if (!isId(message.roomId)) {
        return refuse('voiceSignal needs a roomId');
    }
    if (!isId(message.to)) {
        return refuse('voiceSignal needs the session it is for (to)');
    }
    if (!isVoiceSignal(message.signal)) {
        return refuse(`voiceSignal needs a signal: { kind: offer | answer, sdp } with at most ${LIMITS.MAX_VOICE_SDP_LENGTH} characters`);
    }

    const signal = { kind: message.signal.kind, sdp: message.signal.sdp };
    return accept({ type: message.type, roomId: message.roomId, to: message.to, signal });
};

const MESSAGE_CHECKS = new Map([
    [CLIENT_MESSAGE.PING, (message) => accept({ type: message.type })],
    [CLIENT_MESSAGE.SUBSCRIBE, checkSubscribe],
    [CLIENT_MESSAGE.UNSUBSCRIBE, checkUnsubscribe],
    [CLIENT_MESSAGE.ACTION, checkAction],
    [CLIENT_MESSAGE.COMMAND, checkCommand],
    [CLIENT_MESSAGE.VOICE_JOIN, checkVoiceJoin],
    [CLIENT_MESSAGE.VOICE_LEAVE, checkVoiceLeave],
    [CLIENT_MESSAGE.VOICE_SIGNAL, checkVoiceSignal],
]);

// A parsed realtime message from a client, checked and reduced to the fields its type reads.
export const validateClientMessage = (message) => {
    if (!isPlainObject(message)) {
        return refuse('A message is a JSON object');
    }

    const check = MESSAGE_CHECKS.get(message.type);
    if (!check) {
        return refuse('Unknown message type');
    }
    return check(message);
};
