// The one card frame for every game (A3 "Ivory framed"). The kit draws, the game describes: a
// face is plain data, and null means face down (the shared back).
//
// Face: {
//   tone      the set or kind colour (CSS colour), used by the band, numerals and progress
//   band?     text in the coloured band across the top (a district, 'Action')
//   value?    a number in a coin in the band (PlayDeal's bank value)
//   title?    the card's name under the band
//   ladder?   [[count, rent], ...] rows pinned to the bottom (PlayDeal rent)
//   big?      a large centred numeral or glyph ('7', '×2', '★')
//   corner?   a small index in the top-left and, rotated, the bottom-right
//   label?    small caps text along the bottom ('Money', 'Wild · any number')
//   progress? { at, of }: a 1→N tick bar across the top (PlayCount's 1→12)
//   ariaLabel? what a screen reader says; defaults to title, big or band
// }
import { forwardRef } from 'react';

export const CARD_SIZES = ['xs', 'sm', 'md', 'lg', 'xl'];

/** What a screen reader should hear for a face. */
export function describeFace(face) {
    if (!face) {
        return 'Face-down card';
    }
    if (face.ariaLabel) {
        return face.ariaLabel;
    }

    const parts = [];
    for (const part of [face.band, face.title, face.big, face.label]) {
        if (part !== undefined && part !== null && part !== '') {
            parts.push(String(part));
        }
    }
    if (parts.length === 0) {
        return 'Card';
    }
    return parts.join(', ');
}

/** The data-* attributes that turn the card's states on in ui-kit.css. */
function stateAttributes({ size, selected, chosen, targetable, disabled }) {
    const attributes = { 'data-size': size };
    if (selected) {
        attributes['data-selected'] = '';
    }
    if (chosen) {
        attributes['data-chosen'] = '';
    }
    if (targetable) {
        attributes['data-targetable'] = '';
    }
    if (disabled) {
        attributes['data-disabled'] = '';
    }
    return attributes;
}

function CardBand({ face }) {
    return (
        <div className="pk-card__band">
            {face.value !== undefined && face.value !== null && <span className="pk-coin">{face.value}</span>}
            {face.band && <span className="pk-card__band-name">{face.band}</span>}
        </div>
    );
}

function CardLadder({ rows }) {
    const cells = [];
    for (const [count, rent] of rows) {
        cells.push(<span key={`c${count}`}>{count}</span>);
        cells.push(<b key={`r${count}`}>{rent}</b>);
    }
    return <div className="pk-card__ladder">{cells}</div>;
}

function CardProgress({ at, of }) {
    const ticks = [];
    for (let step = 1; step <= of; step += 1) {
        ticks.push(<i key={step} data-on={step <= at ? '' : undefined} />);
    }
    return <div className="pk-card__progress">{ticks}</div>;
}

function CardFaceContent({ face }) {
    const hasBand = Boolean(face.band) || (face.value !== undefined && face.value !== null);
    return (
        <>
            {hasBand && <CardBand face={face} />}
            {face.progress && <CardProgress at={face.progress.at} of={face.progress.of} />}
            {face.title && <div className="pk-card__title">{face.title}</div>}
            {face.ladder && <CardLadder rows={face.ladder} />}
            {face.big !== undefined && face.big !== null && <div className="pk-card__big">{face.big}</div>}
            {face.corner !== undefined && <div className="pk-card__corner">{face.corner}</div>}
            {face.corner !== undefined && <div className="pk-card__corner pk-card__corner--end">{face.corner}</div>}
            {face.label && <div className="pk-card__label">{face.label}</div>}
        </>
    );
}

/**
 * One card. With `onTap` it is a button (tap-to-select / tap-to-target, G1); without, a plain
 * element. `backTone` colours the back's ring (defaults to the accent). `chosen` marks a card
 * already tapped as one of a move's places (the card a swap gives away) while the next is picked.
 */
export const Card = forwardRef(function Card(
    { face, size = 'md', selected = false, chosen = false, targetable = false, disabled = false, onTap, backTone, className = '', style, ...rest },
    ref,
) {
    const isFaceDown = !face;
    const classes = ['pk-card'];
    if (isFaceDown) {
        classes.push('pk-card--back');
    }
    if (className) {
        classes.push(className);
    }

    const tone = isFaceDown ? backTone : face.tone;
    const cardStyle = { ...style };
    if (tone) {
        cardStyle['--set'] = tone;
    }

    const shared = {
        ref,
        className: classes.join(' '),
        style: cardStyle,
        ...stateAttributes({ size, selected, chosen, targetable, disabled }),
        ...rest,
    };
    const content = isFaceDown ? null : <CardFaceContent face={face} />;

    if (onTap) {
        return (
            <button
                type="button"
                {...shared}
                aria-label={describeFace(face)}
                aria-pressed={selected}
                disabled={disabled}
                onClick={onTap}
            >
                {content}
            </button>
        );
    }
    return (
        <div {...shared} role="img" aria-label={describeFace(face)}>
            {content}
        </div>
    );
});
