import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { colorVariables, accentFor, hexToRgbChannels, surface, text } from '../src/tokens.js';
import { planFlights, ownerOf } from '../src/motion/planFlights.js';
import { MOTION_PRESETS } from '../src/motion/presets.js';
import { cueFor, SHELL_CUES } from '../src/feedback/cues.js';
import { fanLayout } from '../src/components/Hand.jsx';
import { initialsOf, seatColor } from '../src/components/Seat.jsx';
import { remainingFraction } from '../src/components/TurnTimerRing.jsx';

const rect = (left, top) => ({ left, top, width: 40, height: 56 });

// The lightest that --glass-fill gets, in its lit corner.
const LIT_GLASS = '#313c5b';

function luminance(hex) {
    const [red, green, blue] = hexToRgbChannels(hex).split(' ').map((value) => {
        const channel = Number(value) / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

describe('tokens', () => {
    it('declares every colour variable in ui-kit.css with the same value', () => {
        const css = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/styles/ui-kit.css'), 'utf8');
        for (const [name, value] of Object.entries(colorVariables())) {
            expect(css).toContain(`${name}: ${value};`);
        }
    });

    it.each(text)('keeps %s readable (WCAG AA) on ink and on glass', (color) => {
        for (const background of [surface.ink0, surface.ink3, LIT_GLASS]) {
            const contrast = (luminance(color) + 0.05) / (luminance(background) + 0.05);
            expect(contrast).toBeGreaterThanOrEqual(4.5);
        }
    });

    it('falls back to the platform accent for unknown games', () => {
        expect(accentFor('playflip')).toBe('#ff5a86');
        expect(accentFor('climb')).toBe('#8b7cff');
        expect(accentFor(null)).toBe('#8b7cff');
    });

    it('turns hex into rgb channels', () => {
        expect(hexToRgbChannels('#070a12')).toBe('7 10 18');
    });
});

describe('planFlights', () => {
    const board = {
        anchors: { deck: rect(10, 10), 'hand:1': rect(100, 300), 'seat:2': rect(200, 20), 'build:1': rect(50, 150) },
        perPlayerKinds: new Set(['hand', 'discard']),
    };

    it('plans one staggered flight per cardMoved event with both ends on screen', () => {
        const events = [
            { type: 'cardMoved', cardId: 4, from: 'deck', to: 'hand:1' },
            { type: 'phaseChanged' },
            { type: 'cardMoved', cardId: 5, from: 'deck', to: 'hand:1' },
        ];
        const flights = planFlights(events, board, MOTION_PRESETS.physical);
        expect(flights).toHaveLength(2);
        expect(flights[0]).toMatchObject({ cardId: 4, faceUp: true, from: board.anchors.deck, delay: 0, duration: 320 });
        expect(flights[1].delay).toBe(60);
    });

    it('flies into a hidden zone to its owner seat, face down when redacted', () => {
        const flights = planFlights([{ type: 'cardMoved', cardId: null, from: 'deck', to: 'hand:2' }], board, MOTION_PRESETS.physical);
        expect(flights).toEqual([expect.objectContaining({ cardId: null, faceUp: false, to: board.anchors['seat:2'] })]);
    });

    it('skips moves with an end that is not drawn and has no owner seat', () => {
        const events = [
            { type: 'cardMoved', cardId: 1, from: null, to: 'deck' },
            { type: 'cardMoved', cardId: 2, from: 'deck', to: 'discard:3:1' },
        ];
        expect(planFlights(events, board, MOTION_PRESETS.physical)).toEqual([]);
    });

    it('lands a card in its own slot when the table draws one', () => {
        const withSlot = { ...board, anchors: { ...board.anchors, 'card:5': rect(120, 310) } };
        const events = [
            { type: 'cardMoved', cardId: 5, from: 'deck', to: 'hand:1' },
            { type: 'cardMoved', cardId: 6, from: 'deck', to: 'hand:1' },
        ];
        const [five, six] = planFlights(events, withSlot, MOTION_PRESETS.physical);
        expect(five).toMatchObject({ to: withSlot.anchors['card:5'], fromZoneId: 'deck', toZoneId: 'hand:1' });
        expect(six.to).toEqual(board.anchors['hand:1']);
    });

    it('reads owners from per-player zone ids only', () => {
        const kinds = new Set(['hand', 'discard']);
        expect(ownerOf('hand:2', kinds)).toBe(2);
        expect(ownerOf('discard:2:1', kinds)).toBe(2);
        expect(ownerOf('build:1', kinds)).toBeNull();
        expect(ownerOf('hand:abc', kinds)).toBe('abc');
    });
});

describe('cueFor', () => {
    const settings = { muted: false, volume: 0.7, haptics: true };

    it('gives the turn cue only to the player whose turn it is', () => {
        const event = { type: 'turnStarted', playerId: 2 };
        expect(cueFor(event, 2, SHELL_CUES, settings)).toEqual({ haptic: [20, 40, 20], sound: 'chime', volume: 0.7 });
        expect(cueFor(event, 3, SHELL_CUES, settings)).toBeNull();
    });

    it('gives a request cue to its target', () => {
        const event = { type: 'requestOpened', playerId: 1, targetId: 3 };
        expect(cueFor(event, 3, SHELL_CUES, settings)).not.toBeNull();
        expect(cueFor(event, 1, SHELL_CUES, settings)).toBeNull();
    });

    it('drops sound when muted and haptics when they are off', () => {
        const cue = cueFor({ type: 'turnStarted', playerId: 1 }, 1, SHELL_CUES, { muted: true, volume: 1, haptics: false });
        expect(cue).toEqual({ haptic: null, sound: null, volume: 1 });
    });

    it('ignores events with no cue', () => {
        expect(cueFor({ type: 'somethingElse' }, 1, SHELL_CUES, settings)).toBeNull();
    });

    it('works out a row\'s sound and haptic per event when they are functions, with the view', () => {
        const cues = {
            cardMoved: {
                who: 'all',
                haptic: (event, viewerId) => (event.to === `hand:${viewerId}` ? [10] : null),
                sound: (event, viewerId, view) => `${view.name}:${event.to}`,
            },
        };
        const event = { type: 'cardMoved', to: 'hand:2' };
        expect(cueFor(event, 2, cues, settings, { name: 'v' })).toEqual({ haptic: [10], sound: 'v:hand:2', volume: 0.7 });
        expect(cueFor(event, 3, cues, settings, { name: 'v' })).toEqual({ haptic: null, sound: 'v:hand:2', volume: 0.7 });
    });

    it('doesn\'t ask a sound function when muted', () => {
        const sound = vi.fn(() => 'x');
        const cue = cueFor({ type: 'any' }, 1, { any: { who: 'all', haptic: null, sound } }, { ...settings, muted: true });
        expect(cue.sound).toBeNull();
        expect(sound).not.toHaveBeenCalled();
    });
});

describe('fanLayout', () => {
    it('keeps a small hand at its natural spacing, centred and tilted symmetrically', () => {
        const { slots, scrolls } = fanLayout({ count: 3, cardWidth: 64, containerWidth: 360 });
        expect(scrolls).toBe(false);
        expect(slots[0].offset).toBe(0);
        expect(slots[1].offset).toBeCloseTo(64 * 0.78 - 64);
        expect(slots[0].rotate).toBe(-slots[2].rotate);
        expect(slots[1].rotate).toBe(0);
    });

    it('tightens a big hand to fit, then scrolls past the minimum', () => {
        const tight = fanLayout({ count: 12, cardWidth: 64, containerWidth: 360 });
        expect(tight.scrolls).toBe(false);
        expect(64 + 11 * (64 + tight.slots[1].offset)).toBeLessThanOrEqual(360.001);

        expect(fanLayout({ count: 30, cardWidth: 64, containerWidth: 360 }).scrolls).toBe(true);
    });

    it('is empty for no cards', () => {
        expect(fanLayout({ count: 0, cardWidth: 64, containerWidth: 300 })).toEqual({ slots: [], scrolls: false });
    });
});

describe('seats and timers', () => {
    it('makes initials from names', () => {
        expect(initialsOf('Mia')).toBe('MI');
        expect(initialsOf('jo ann')).toBe('JA');
        expect(initialsOf('  ')).toBe('?');
    });

    it('colours by seat and wraps', () => {
        expect(seatColor(1)).toBe('#5b6bff');
        expect(seatColor(9)).toBe(seatColor(1));
    });

    it('computes the timer fraction, clamped', () => {
        expect(remainingFraction(10_000, 20_000, 0)).toBe(0.5);
        expect(remainingFraction(10_000, 20_000, 50_000)).toBe(0);
        expect(remainingFraction(null, 20_000, 0)).toBe(1);
    });
});
