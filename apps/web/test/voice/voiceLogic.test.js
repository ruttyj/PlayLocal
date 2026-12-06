import { describe, expect, it } from 'vitest';
import {
    hasSession,
    hostMutedIdsOf,
    isAudible,
    isMicLive,
    isOfferer,
    isVoiceOn,
    joinErrorMessage,
    otherSessions,
    visibleSpeakers,
} from '@/voice/voiceLogic.js';
import { readLocalMutes, writeLocalMutes } from '@/voice/voicePreferences.js';

function roomWith({ enabled = null, participants = [], members = [] } = {}) {
    return { voice: { enabled, participants }, members };
}

describe('isVoiceOn', () => {
    it('follows the game\'s flag until the host chooses, then the host\'s choice', () => {
        expect(isVoiceOn(roomWith(), { voice: true })).toBe(true);
        expect(isVoiceOn(roomWith(), { voice: false })).toBe(false);
        expect(isVoiceOn(roomWith(), {})).toBe(false);
        expect(isVoiceOn(roomWith({ enabled: false }), { voice: true })).toBe(false);
        expect(isVoiceOn(roomWith({ enabled: true }), {})).toBe(true);
    });
});

describe('sessions', () => {
    const room = roomWith({ participants: [{ playerId: 'a', sessionId: 's1' }, { playerId: 'b', sessionId: 's2' }] });

    it('lists everyone else\'s session and finds one', () => {
        expect(otherSessions(room, 's1')).toEqual([{ playerId: 'b', sessionId: 's2' }]);
        expect(hasSession(room, 's2')).toBe(true);
        expect(hasSession(room, 's9')).toBe(false);
    });

    it('picks exactly one offerer for any pair', () => {
        expect(isOfferer('s1', 's2')).toBe(true);
        expect(isOfferer('s2', 's1')).toBe(false);
    });
});

describe('who is heard', () => {
    const hostMutedIds = hostMutedIdsOf(roomWith({ members: [{ playerId: 'loud', voiceMuted: true }, { playerId: 'calm', voiceMuted: false }] }));

    it('reads the host mutes off the members', () => {
        expect([...hostMutedIds]).toEqual(['loud']);
    });

    it('plays nobody while deafened, and nobody muted here or by the host', () => {
        const localMutes = new Set(['rude']);
        expect(isAudible('calm', { deafened: false, localMutes, hostMutedIds })).toBe(true);
        expect(isAudible('rude', { deafened: false, localMutes, hostMutedIds })).toBe(false);
        expect(isAudible('loud', { deafened: false, localMutes, hostMutedIds })).toBe(false);
        expect(isAudible('calm', { deafened: true, localMutes, hostMutedIds })).toBe(false);
    });

    it('sends the mic only when it is on, not deafened and not host-muted', () => {
        expect(isMicLive({ micMuted: false, deafened: false, isHostMuted: false })).toBe(true);
        expect(isMicLive({ micMuted: true, deafened: false, isHostMuted: false })).toBe(false);
        expect(isMicLive({ micMuted: false, deafened: true, isHostMuted: false })).toBe(false);
        expect(isMicLive({ micMuted: false, deafened: false, isHostMuted: true })).toBe(false);
    });

    it('shows as talking only those this phone hears, and itself while its mic is live', () => {
        const speaking = new Set(['me', 'calm', 'rude']);
        const options = { me: 'me', isMicOn: true, deafened: false, localMutes: new Set(['rude']), hostMutedIds };
        expect([...visibleSpeakers(speaking, options)]).toEqual(['me', 'calm']);
        expect([...visibleSpeakers(speaking, { ...options, isMicOn: false })]).toEqual(['calm']);
    });
});

describe('joinErrorMessage', () => {
    it('says what to do about the microphone', () => {
        expect(joinErrorMessage({ name: 'NotAllowedError' })).toMatch(/Allow the microphone/);
        expect(joinErrorMessage({ name: 'NotFoundError' })).toMatch(/No microphone/);
        expect(joinErrorMessage({ code: 'voice_off' })).toMatch(/off in this room/);
    });
});

describe('remembered mutes', () => {
    function memoryStorage() {
        const values = new Map();
        return {
            getItem: (key) => values.get(key) ?? null,
            setItem: (key, value) => values.set(key, value),
        };
    }

    it('reads back what was written, and nothing from a broken entry', () => {
        const storage = memoryStorage();
        expect(readLocalMutes(storage)).toEqual(new Set());

        writeLocalMutes(new Set(['p1', 'p2']), storage);
        expect(readLocalMutes(storage)).toEqual(new Set(['p1', 'p2']));

        storage.setItem('play.voice', '{ broken');
        expect(readLocalMutes(storage)).toEqual(new Set());
    });
});
