import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    CLIENT_MESSAGE,
    ERROR_CODE,
    LIMITS,
    ROOM_ACTION,
    validateActionBody,
    validateClientMessage,
    validateDisplayName,
    validateGameCommand,
    validatePreset,
    validatePresetChanges,
    validateRoomCode,
} from '../src/index.js';

const assertRefused = (result) => {
    assert.equal(result.ok, false);
    assert.equal(typeof result.error.message, 'string');
};

describe('validateDisplayName', () => {
    it('trims and collapses spaces', () => {
        assert.deepEqual(validateDisplayName('  Sam   Smith '), { ok: true, value: 'Sam Smith' });
    });

    it('refuses empty, too long, non-text and control characters', () => {
        assertRefused(validateDisplayName('   '));
        assertRefused(validateDisplayName('x'.repeat(LIMITS.DISPLAY_NAME_MAX + 1)));
        assertRefused(validateDisplayName(42));
        assertRefused(validateDisplayName('Sam‮evil'));
    });
});

describe('validateRoomCode', () => {
    it('upper-cases and drops dashes and spaces', () => {
        assert.deepEqual(validateRoomCode(' abcd-efgh '), { ok: true, value: 'ABCDEFGH' });
    });

    it('accepts every length from the shortest to the longest code', () => {
        assert.deepEqual(validateRoomCode('abcd'), { ok: true, value: 'ABCD' });
        assert.deepEqual(validateRoomCode('ABCDEF'), { ok: true, value: 'ABCDEF' });
    });

    it('refuses the wrong length and look-alike characters', () => {
        assertRefused(validateRoomCode('ABC'));
        assertRefused(validateRoomCode('ABCDEFGHJ'));
        assertRefused(validateRoomCode('ABCDEFG0'));
        assertRefused(validateRoomCode(null));
    });
});

describe('validateGameCommand', () => {
    it('accepts a small plain command and returns a copy', () => {
        const command = { type: 'play', cardId: 3, targets: [1, 2] };
        const result = validateGameCommand(command);

        assert.equal(result.ok, true);
        assert.deepEqual(result.value, command);
        assert.notEqual(result.value, command);
    });

    it('refuses a playerId: the server sets it', () => {
        assertRefused(validateGameCommand({ type: 'play', playerId: 2 }));
    });

    it('refuses bad types, non-JSON values, deep nesting and big commands', () => {
        assertRefused(validateGameCommand({ type: '../etc' }));
        assertRefused(validateGameCommand({ type: 'x'.repeat(LIMITS.MAX_TYPE_LENGTH + 1) }));
        assertRefused(validateGameCommand({ type: 'play', amount: Infinity }));
        assertRefused(validateGameCommand({ type: 'play', when: new Date() }));
        assertRefused(validateGameCommand({ type: 'play', deep: [[[[[[[1]]]]]]] }));
        assertRefused(validateGameCommand({ type: 'play', text: 'x'.repeat(LIMITS.MAX_COMMAND_BYTES) }));
        assertRefused(validateGameCommand([]));
    });
});

describe('validateActionBody', () => {
    it('keeps only the fields each action reads', () => {
        const result = validateActionBody(ROOM_ACTION.KICK, { playerId: 'p1', extra: true });
        assert.deepEqual(result, { ok: true, value: { playerId: 'p1' } });
    });

    it('treats a missing body as empty', () => {
        assert.deepEqual(validateActionBody(ROOM_ACTION.START), { ok: true, value: {} });
    });

    it('checks each action\'s fields', () => {
        assertRefused(validateActionBody(ROOM_ACTION.READY, { ready: 'yes' }));
        assertRefused(validateActionBody(ROOM_ACTION.SET_GAME, {}));
        assertRefused(validateActionBody(ROOM_ACTION.SET_OPTIONS, { options: [1] }));
        assertRefused(validateActionBody(ROOM_ACTION.COMMAND, { command: { type: 'x', playerId: 1 } }));
        assertRefused(validateActionBody(ROOM_ACTION.JOIN, { code: 'nope' }));
    });

    it('takes a room code and a seat number for takeSeat', () => {
        const result = validateActionBody(ROOM_ACTION.TAKE_SEAT, { code: 'ab-cd', seat: 2, playerId: 'p1' });
        assert.deepEqual(result, { ok: true, value: { code: 'ABCD', seat: 2 } });

        assertRefused(validateActionBody(ROOM_ACTION.TAKE_SEAT, { code: 'nope!', seat: 2 }));
        for (const seat of [undefined, '2', 1.5, 0, LIMITS.ROOM_MAX_MEMBERS + 1]) {
            assertRefused(validateActionBody(ROOM_ACTION.TAKE_SEAT, { code: 'ABCD', seat }));
        }
    });

    it('accepts create with or without a game and options', () => {
        assert.deepEqual(validateActionBody(ROOM_ACTION.CREATE, {}), { ok: true, value: {} });
        const result = validateActionBody(ROOM_ACTION.CREATE, { gameId: 'climb', options: { stockSize: 2 } });
        assert.deepEqual(result.value, { gameId: 'climb', options: { stockSize: 2 } });
    });

    // Games bound their own options; this catches one that forgets to.
    it('refuses option numbers that are not whole or are huge, however deep', () => {
        for (const options of [{ size: 1e300 }, { size: 2.5 }, { size: -1e7 }, { nested: { list: [3, 1e9] } }]) {
            assertRefused(validateActionBody(ROOM_ACTION.SET_OPTIONS, { options }));
            assertRefused(validateActionBody(ROOM_ACTION.CREATE, { options }));
        }

        const fine = { size: 1_000_000, low: -1_000_000, name: 'x', flag: true, none: null, list: [1, 2] };
        assert.deepEqual(validateActionBody(ROOM_ACTION.SET_OPTIONS, { options: fine }).value, { options: fine });
    });

    it('refuses an unknown action with UNKNOWN_ACTION', () => {
        const result = validateActionBody('toString', {});
        assert.equal(result.error.code, ERROR_CODE.UNKNOWN_ACTION);
    });
});

describe('validateClientMessage', () => {
    it('accepts each message type', () => {
        assert.equal(validateClientMessage({ type: CLIENT_MESSAGE.PING }).ok, true);
        assert.equal(validateClientMessage({ type: CLIENT_MESSAGE.UNSUBSCRIBE, roomId: 'r' }).ok, true);

        const subscribe = validateClientMessage({ type: CLIENT_MESSAGE.SUBSCRIBE, roomId: 'r', epoch: 'e', lastSeq: 4 });
        assert.deepEqual(subscribe.value, { type: 'subscribe', roomId: 'r', epoch: 'e', lastSeq: 4 });

        const action = validateClientMessage({ type: CLIENT_MESSAGE.ACTION, requestId: '1', roomId: 'r', name: 'ready', body: { ready: true } });
        assert.deepEqual(action.value.body, { ready: true });

        const command = validateClientMessage({ type: CLIENT_MESSAGE.COMMAND, requestId: '2', roomId: 'r', command: { type: 'endTurn' } });
        assert.deepEqual(command.value.command, { type: 'endTurn' });
    });

    it('refuses unknown types, half a position and missing fields', () => {
        assertRefused(validateClientMessage({ type: 'hack' }));
        assertRefused(validateClientMessage('ping'));
        assertRefused(validateClientMessage({ type: CLIENT_MESSAGE.SUBSCRIBE, roomId: 'r', epoch: 'e' }));
        assertRefused(validateClientMessage({ type: CLIENT_MESSAGE.ACTION, roomId: 'r', name: 'ready' }));
        assertRefused(validateClientMessage({ type: CLIENT_MESSAGE.COMMAND, requestId: '1', roomId: 'r' }));
    });
});

describe('validatePreset', () => {
    it('tidies the name and keeps only the fields it reads', () => {
        const preset = validatePreset({ name: '  Wild   night ', options: { deck: { PLUS_1: 30 } }, extra: 1 });
        assert.deepEqual(preset.value, { name: 'Wild night', options: { deck: { PLUS_1: 30 } } });
    });

    it('refuses a missing or long name, and options that are not plain small values', () => {
        assertRefused(validatePreset(undefined));
        assertRefused(validatePreset({ name: ' ', options: {} }));
        assertRefused(validatePreset({ name: 'x'.repeat(LIMITS.PRESET_NAME_MAX + 1), options: {} }));
        assertRefused(validatePreset({ name: 'Fine' }));
        assertRefused(validatePreset({ name: 'Fine', options: { deck: { PLUS_1: 1.5 } } }));
    });
});

describe('validatePresetChanges', () => {
    it('takes a name, options or both, and leaves out what the body leaves out', () => {
        assert.deepEqual(validatePresetChanges({ name: '  Wild   night ', extra: 1 }).value, { name: 'Wild night' });
        assert.deepEqual(validatePresetChanges({ options: { stepCards: true } }).value, { options: { stepCards: true } });
        assert.deepEqual(validatePresetChanges({ name: 'Both', options: {} }).value, { name: 'Both', options: {} });
    });

    it('checks what is there like a new preset', () => {
        assertRefused(validatePresetChanges(undefined));
        assertRefused(validatePresetChanges({ name: ' ' }));
        assertRefused(validatePresetChanges({ name: null }));
        assertRefused(validatePresetChanges({ name: 'Fine', options: { deck: { PLUS_1: 1.5 } } }));
    });
});

describe('voice messages', () => {
    it('accepts join, leave and a signal, keeping only the fields they read', () => {
        const join = validateClientMessage({ type: CLIENT_MESSAGE.VOICE_JOIN, requestId: '1', roomId: 'r', extra: 1 });
        assert.deepEqual(join.value, { type: 'voiceJoin', requestId: '1', roomId: 'r' });

        const leave = validateClientMessage({ type: CLIENT_MESSAGE.VOICE_LEAVE, roomId: 'r' });
        assert.deepEqual(leave.value, { type: 'voiceLeave', roomId: 'r' });

        const signal = validateClientMessage({
            type: CLIENT_MESSAGE.VOICE_SIGNAL,
            roomId: 'r',
            to: 's2',
            signal: { kind: 'offer', sdp: 'v=0', from: 'forged' },
        });
        assert.deepEqual(signal.value, { type: 'voiceSignal', roomId: 'r', to: 's2', signal: { kind: 'offer', sdp: 'v=0' } });
    });

    it('refuses a join without a requestId and signals of the wrong kind or size', () => {
        assertRefused(validateClientMessage({ type: CLIENT_MESSAGE.VOICE_JOIN, roomId: 'r' }));
        assertRefused(validateClientMessage({ type: CLIENT_MESSAGE.VOICE_SIGNAL, roomId: 'r', to: 's', signal: { kind: 'candidate', sdp: 'x' } }));
        assertRefused(validateClientMessage({ type: CLIENT_MESSAGE.VOICE_SIGNAL, roomId: 'r', signal: { kind: 'offer', sdp: 'x' } }));

        const tooLong = 'x'.repeat(LIMITS.MAX_VOICE_SDP_LENGTH + 1);
        assertRefused(validateClientMessage({ type: CLIENT_MESSAGE.VOICE_SIGNAL, roomId: 'r', to: 's', signal: { kind: 'answer', sdp: tooLong } }));
    });

    it('checks the voice room actions', () => {
        assert.deepEqual(validateActionBody(ROOM_ACTION.SET_VOICE, { enabled: null }).value, { enabled: null });
        assert.deepEqual(validateActionBody(ROOM_ACTION.SET_VOICE, { enabled: false }).value, { enabled: false });
        assertRefused(validateActionBody(ROOM_ACTION.SET_VOICE, { enabled: 'yes' }));
        assertRefused(validateActionBody(ROOM_ACTION.SET_VOICE, {}));

        assert.deepEqual(validateActionBody(ROOM_ACTION.VOICE_MUTE, { playerId: 'p1' }).value, { playerId: 'p1' });
        assertRefused(validateActionBody(ROOM_ACTION.VOICE_UNMUTE, {}));
    });
});
