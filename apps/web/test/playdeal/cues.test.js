// PlayDeal's cue rows: which sound each event gets on each phone, with events from the real
// engine so the zone ids and request fields are the ones the server sends.
import { describe, expect, it } from 'vitest';
import { SHELL_CUES, cueFor } from '@play/ui-kit';
import { PLAYDEAL_EVENT_CUES, Sound } from '@/games/playdeal/cues.js';
import { playDeal } from '@play/game-playdeal';
import { buildMatch, cardIdIn } from './fixture.js';

const CUES = { ...SHELL_CUES, ...PLAYDEAL_EVENT_CUES };
const SETTINGS = { muted: false, volume: 0.7, haptics: true };

/** Dispatches the command for player 1 and returns { events, view } as `seat` gets them. */
function play(runtime, command, seat) {
    const result = runtime.dispatch({ playerId: 1, ...command });
    expect(result.ok).toBe(true);
    return { events: playDeal.redactEvents(result.events, seat), view: runtime.view(seat) };
}

function soundsOf(events, seat, view) {
    const sounds = [];
    for (const event of events) {
        const cue = cueFor(event, seat, CUES, SETTINGS, view);
        if (cue?.sound) {
            sounds.push(cue.sound);
        }
    }
    return sounds;
}

function cueOfType(events, type, seat, view) {
    const event = events.find((candidate) => candidate.type === type);
    return cueFor(event, seat, CUES, SETTINGS, view);
}

describe('PlayDeal cues', () => {
    it('draws loudly for the drawer and quietly for everyone else', () => {
        const { runtime } = buildMatch({ hands: { 1: ['CASH_1'] } });
        const mine = play(runtime, { type: 'drawCards' }, 1);
        expect(soundsOf(mine.events, 1, mine.view)).toContain(Sound.DRAW);

        const { runtime: other } = buildMatch({ hands: { 1: ['CASH_1'] } });
        const theirs = play(other, { type: 'drawCards' }, 2);
        expect(soundsOf(theirs.events, 2, theirs.view)).toContain(Sound.THEY_DRAW);
        expect(soundsOf(theirs.events, 2, theirs.view)).not.toContain(Sound.DRAW);
    });

    it('rings the till for a banked card', () => {
        const { runtime, state } = buildMatch({ drawn: true, hands: { 1: ['CASH_3'] } });
        const { events, view } = play(runtime, { type: 'bankCard', cardId: cardIdIn(state, 'hand:1', 'CASH_3') }, 2);
        expect(soundsOf(events, 2, view)).toEqual([Sound.CASH]);
    });

    it('lays a property down with a card sound and a house with power tools', () => {
        const { runtime, state } = buildMatch({
            drawn: true,
            hands: { 1: ['HOUSE'] },
            collections: { 1: [['PROPERTY_BROWN_1', 'PROPERTY_BROWN_2']] },
        });
        const collectionId = state.collections.idsOf(1)[0];
        const { events, view } = play(runtime, { type: 'addBuilding', cardId: cardIdIn(state, 'hand:1', 'HOUSE'), collectionId }, 1);
        expect(soundsOf(events, 1, view)).toContain(Sound.BUILD);
    });

    it('knocks for the target of a Debt Call and buzzes only them', () => {
        const { runtime, state } = buildMatch({ drawn: true, hands: { 1: ['DEBT_CALL'] } });
        const command = { type: 'playAction', cardId: cardIdIn(state, 'hand:1', 'DEBT_CALL'), targetPlayerId: 2 };
        const { events, view } = play(runtime, command, 2);

        expect(cueOfType(events, 'requestOpened', 2, view)).toMatchObject({ sound: Sound.KNOCK, haptic: [40] });
        expect(cueOfType(events, 'requestOpened', 1, runtime.view(1))).toMatchObject({ sound: Sound.NEW_REQUEST, haptic: null });
    });

    it('plays the trumpets for a Block Party', () => {
        const { runtime, state } = buildMatch({ drawn: true, players: [1, 2, 3], hands: { 1: ['BLOCK_PARTY'] } });
        const { events, view } = play(runtime, { type: 'playAction', cardId: cardIdIn(state, 'hand:1', 'BLOCK_PARTY') }, 2);
        expect(cueOfType(events, 'requestOpened', 2, view).sound).toBe(Sound.BIRTHDAY);
    });

    it('laughs at the target of a Hostile Takeover, and quietly for the rest', () => {
        const event = { type: 'requestOpened', kind: 'stealCollection', authorId: 1, targetId: 2, payload: {} };
        expect(cueFor(event, 2, CUES, SETTINGS, null).sound).toBe(Sound.EVIL_LAUGH);
        expect(cueFor(event, 3, CUES, SETTINGS, null).sound).toBe(Sound.QUIET_EVIL_LAUGH);
    });

    it('greets the start of the viewer\'s turn with the original chime', () => {
        expect(cueFor({ type: 'turnStarted', playerId: 1 }, 1, CUES, SETTINGS).sound).toBe(Sound.YOUR_TURN);
    });
});
