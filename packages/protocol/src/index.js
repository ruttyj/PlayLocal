// The public API of @play/protocol: what the Play server and web client agree on. Types for the
// messages are JSDoc typedefs in types.js.
export {
    API_PREFIX,
    REALTIME_PATH,
    IDENTITY_COOKIE,
    HOST_COOKIE,
    HOST_TOKEN_PARAM,
    LIMITS,
    ROOM_CODE_ALPHABET,
    ROOM_STATUS,
    MATCH_STATUS,
    MEMBER_ROLE,
    ROOM_ACTION,
    CLIENT_MESSAGE,
    SERVER_MESSAGE,
    ERROR_CODE,
} from './constants.js';
export {
    isPlainObject,
    validateDisplayName,
    validateRoomCode,
    validateGameCommand,
    validateActionBody,
    validatePreset,
    validatePresetChanges,
    validateClientMessage,
} from './validate.js';
