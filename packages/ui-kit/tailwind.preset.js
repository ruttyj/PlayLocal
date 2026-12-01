// The Tailwind preset every Play package builds with, so `bg-ink-2`, `text-acc` and `font-display`
// mean the same thing in the shell and in each game's table. Colours point at the CSS variables
// that ui-kit.css declares, which is what lets GameTheme re-skin the accent at runtime.
import { elevation, fonts, radii, typeScale } from './src/tokens.js';

/** A colour backed by a `--name-rgb` variable, so opacity modifiers (`bg-acc/20`) work. */
function variableColor(name) {
    return `rgb(var(--${name}-rgb) / <alpha-value>)`;
}

function pixels(scale) {
    const result = {};
    for (const [name, value] of Object.entries(scale)) {
        result[name] = `${value}px`;
    }
    return result;
}

export default {
    theme: {
        extend: {
            colors: {
                ink: {
                    0: variableColor('ink-0'),
                    1: variableColor('ink-1'),
                    2: variableColor('ink-2'),
                    3: variableColor('ink-3'),
                    4: variableColor('ink-4'),
                },
                tx: {
                    0: variableColor('tx-0'),
                    1: variableColor('tx-1'),
                    2: variableColor('tx-2'),
                },
                acc: variableColor('acc'),
                ok: variableColor('ok'),
                bad: variableColor('bad'),
                warn: variableColor('warn'),
                paper: variableColor('paper'),
                hair: 'rgba(255, 255, 255, 0.08)',
                'hair-2': 'rgba(255, 255, 255, 0.16)',
            },
            fontFamily: {
                ui: fonts.ui,
                display: fonts.display,
            },
            fontSize: pixels(typeScale),
            borderRadius: {
                ...pixels(radii),
            },
            boxShadow: {
                card: elevation.card,
                raised: elevation.raised,
                sheet: elevation.sheet,
                glow: '0 8px 24px rgb(var(--acc-rgb) / 0.4)',
            },
            spacing: {
                'safe-t': 'env(safe-area-inset-top)',
                'safe-b': 'env(safe-area-inset-bottom)',
            },
        },
    },
};
