// The design tokens (UI decisions A1 "Midnight Table", A2 "Inter + Barlow Condensed", A3 "Ivory
// framed"). This file is the one source: the Tailwind preset reads it, ui-kit.css uses the CSS
// variables it describes, and game code can import the raw values for inline SVG.

// --- Colour -------------------------------------------------------------

// Surfaces, from the page (ink0) up to raised controls (ink4).
export const surface = {
    ink0: '#070a12',
    ink1: '#0c1222',
    ink2: '#141b2e',
    ink3: '#1d2640',
    ink4: '#28324f',
};

// The only colour that changes between games. The shell uses 'platform'.
export const gameAccent = {
    platform: '#8b7cff',
    playdeal: '#e8b04b',
    playskip: '#2fd3c4',
    playflip: '#ff5a86',
};

// Fixed meanings, never re-skinned by a game: "refused" or "busted" always looks the same.
export const status = {
    ok: '#3ddc97',
    bad: '#ff5a67',
    warn: '#ffb547',
};

// Text on ink, strongest first. All three meet WCAG AA on ink0-ink3 and on glass.
export const text = ['#eef1fa', '#b4bbd0', '#9ea9c8'];

// Card faces: ivory paper with dark ink.
export const paper = {
    face: '#f7f2e7',
    ink: '#1a1d27',
    muted: '#6d6656',
};

// Hairline borders on ink.
export const hairline = {
    soft: 'rgba(255, 255, 255, 0.08)',
    strong: 'rgba(255, 255, 255, 0.16)',
};

// Avatar colours, one per seat (seat 1 takes the first). Distinct from every game accent.
export const avatarColors = ['#5b6bff', '#e0569b', '#2fb58a', '#f08a2c', '#36c2e0', '#9b59d0', '#d6b43a', '#e0604a'];

// --- Type ---------------------------------------------------------------

export const fonts = {
    ui: ['"Inter Variable"', 'Inter', '"Segoe UI Variable Text"', '"Segoe UI"', 'system-ui', 'sans-serif'],
    display: ['"Barlow Condensed"', '"Inter Variable"', 'Bahnschrift', '"Arial Narrow"', 'sans-serif'],
};

// Type scale in px (A2): the display face is used from 20 up and on all card text.
export const typeScale = {
    xs: 12,
    sm: 14,
    md: 16,
    lg: 20,
    xl: 28,
    '2xl': 40,
};

// --- Shape and depth ----------------------------------------------------

// Spacing steps in px; Tailwind's default 4px scale already matches, these name the common ones.
export const spacing = {
    gutter: 14,
    gap: 10,
    section: 18,
};

export const radii = {
    sm: 10,
    md: 14,
    lg: 18,
    xl: 22,
    sheet: 28,
};

export const elevation = {
    card: '0 3px 10px rgba(0, 0, 0, 0.45)',
    raised: '0 14px 30px rgba(0, 0, 0, 0.6)',
    sheet: '0 -20px 50px rgba(0, 0, 0, 0.55)',
};

// Card widths in px for each size (A3); a card is 1.4 times as tall as it is wide.
export const cardWidths = {
    xs: 30,
    sm: 44,
    md: 64,
    lg: 84,
    xl: 104,
};

// --- CSS variables ------------------------------------------------------

/** '#070a12' -> '7 10 18', the form Tailwind's `<alpha-value>` colours need. */
export function hexToRgbChannels(hex) {
    const value = hex.replace('#', '');
    const red = parseInt(value.slice(0, 2), 16);
    const green = parseInt(value.slice(2, 4), 16);
    const blue = parseInt(value.slice(4, 6), 16);
    return `${red} ${green} ${blue}`;
}

/** The accent for a game id, or the platform accent for anything unknown (or null). */
export function accentFor(gameId) {
    return gameAccent[gameId] ?? gameAccent.platform;
}

/**
 * The CSS custom properties for an accent colour: `--acc` (hex, for plain CSS) and `--acc-rgb`
 * (channels, for Tailwind's `bg-acc/20`).
 */
export function accentVariables(accentHex) {
    return { '--acc': accentHex, '--acc-rgb': hexToRgbChannels(accentHex) };
}

/**
 * Every colour token as CSS custom properties, each hex colour also as `-rgb` channels.
 * ui-kit.css declares the same values on :root; this is for tests and for anyone who needs them
 * from JS.
 */
export function colorVariables() {
    const variables = {};
    const named = {
        'ink-0': surface.ink0,
        'ink-1': surface.ink1,
        'ink-2': surface.ink2,
        'ink-3': surface.ink3,
        'ink-4': surface.ink4,
        'tx-0': text[0],
        'tx-1': text[1],
        'tx-2': text[2],
        ok: status.ok,
        bad: status.bad,
        warn: status.warn,
        paper: paper.face,
        'paper-ink': paper.ink,
    };
    for (const [name, hex] of Object.entries(named)) {
        variables[`--${name}`] = hex;
        variables[`--${name}-rgb`] = hexToRgbChannels(hex);
    }
    return { ...variables, ...accentVariables(gameAccent.platform) };
}
