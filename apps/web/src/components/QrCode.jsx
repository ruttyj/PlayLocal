// A QR code for a link, drawn as our own SVG (no request to any QR service) in the cards'
// look: an ivory face framed in the game's accent, round ink dots, and rounded eyes whose
// centres take a darkened accent. The colours come from CSS variables (see .qr-card in
// app.css), so the code re-skins with the GameTheme it sits in.
import { useMemo } from 'react';
import { qrShape } from './qrShape.js';

// Blank modules around the code inside the SVG. The card's padding adds more light space, so
// together they make the quiet border scanners look for.
const QUIET_MODULES = 2;
const DOT_RADIUS = 0.4;

/** One SVG path for every dot: each is a circle drawn as two half-circle arcs. */
function dotsPath(dots) {
    const diameter = DOT_RADIUS * 2;
    const parts = [];
    for (const { row, column } of dots) {
        const left = column + 0.5 - DOT_RADIUS;
        const middle = row + 0.5;
        parts.push(`M${left} ${middle}a${DOT_RADIUS} ${DOT_RADIUS} 0 1 0 ${diameter} 0a${DOT_RADIUS} ${DOT_RADIUS} 0 1 0 ${-diameter} 0`);
    }
    return parts.join('');
}

// An eye is a 7x7 ring one module thick around a 3x3 centre. The ring's stroke sits on the
// middle of its outer modules, hence the half-module inset.
function FinderEye({ row, column }) {
    return (
        <g>
            <rect className="qr-card__ring" x={column + 0.5} y={row + 0.5} width={6} height={6} rx={1.9} strokeWidth={1} fill="none" />
            <rect className="qr-card__pupil" x={column + 2} y={row + 2} width={3} height={3} rx={0.9} />
        </g>
    );
}

/**
 * `size` is the side: px, or any CSS length. `label` is what a screen reader says instead of the
 * link, for a link not worth reading out.
 */
export function QrCode({ value, size = 220, label = `QR code for ${value}` }) {
    const shape = useMemo(() => qrShape(value), [value]);
    const side = shape.size + QUIET_MODULES * 2;

    return (
        <div className="qr-card" style={{ width: size, height: size }} role="img" aria-label={label}>
            <svg viewBox={`${-QUIET_MODULES} ${-QUIET_MODULES} ${side} ${side}`} width="100%" height="100%" aria-hidden="true">
                <path className="qr-card__dots" d={dotsPath(shape.dots)} />
                {shape.finders.map((finder) => (
                    <FinderEye key={`${finder.row}-${finder.column}`} row={finder.row} column={finder.column} />
                ))}
            </svg>
        </div>
    );
}
