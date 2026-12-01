// PlayFlip's card faces for the ui-kit Card (A3 "Ivory framed"). The game describes each card in
// view.definitions ({ kind, name, number | bonus | multiplier | action }); this file turns a
// definition into a face. Numbers share one ink colour (no colour bands by value: see the
// identity rules in decisions.md); modifiers are gold; each action has its own colour and glyph.

export const FLIP_TONES = {
    number: '#d8325f',
    modifier: '#b07d0a',
    lockIn: '#2a6fd0',
    tripleDraw: '#7b4ddb',
    lifeline: '#17946a',
};

// Lock In, Triple Draw and Lifeline: the action ids from the game's card definitions.
const ACTION_NAMES = {
    lockIn: 'Lock In',
    tripleDraw: 'Triple Draw',
    lifeline: 'Lifeline',
};

// --- Glyphs -----------------------------------------------------------------------
// Drawn in currentColor so they take the card's tone (.pk-card__big colours with --set).

function LockGlyph() {
    return (
        <svg viewBox="0 0 24 24" width="0.62em" height="0.62em" aria-hidden="true">
            <path d="M7 10V7.5a5 5 0 0 1 10 0V10" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
            <rect x="4.5" y="10" width="15" height="11" rx="2.6" fill="currentColor" />
            <circle cx="12" cy="15.5" r="1.8" fill="#f7f2e7" />
        </svg>
    );
}

function TripleGlyph() {
    return (
        <svg viewBox="0 0 24 24" width="0.66em" height="0.66em" aria-hidden="true">
            <rect x="2" y="7" width="9" height="13" rx="1.8" fill="currentColor" opacity="0.45" />
            <rect x="7.5" y="5.5" width="9" height="13" rx="1.8" fill="currentColor" opacity="0.7" />
            <rect x="13" y="4" width="9" height="13" rx="1.8" fill="currentColor" />
        </svg>
    );
}

function LifelineGlyph() {
    return (
        <svg viewBox="0 0 24 24" width="0.62em" height="0.62em" aria-hidden="true">
            <path d="M12 2.5 20 5.5v6.2c0 4.9-3.4 8.6-8 9.8-4.6-1.2-8-4.9-8-9.8V5.5z" fill="currentColor" />
            <path d="M12 8v7M8.5 11.5h7" stroke="#f7f2e7" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
    );
}

const ACTION_GLYPHS = {
    lockIn: LockGlyph,
    tripleDraw: TripleGlyph,
    lifeline: LifelineGlyph,
};

/** The glyph element for an action id, for use outside cards (chips, banners). */
export function ActionGlyph({ action }) {
    const Glyph = ACTION_GLYPHS[action];
    if (!Glyph) {
        return null;
    }
    return <Glyph />;
}

export function actionName(action) {
    return ACTION_NAMES[action] ?? action;
}

// --- Faces ------------------------------------------------------------------------

export function numberFace(number) {
    return {
        tone: FLIP_TONES.number,
        big: String(number),
        corner: String(number),
        ariaLabel: String(number),
    };
}

function modifierFace(definition) {
    if (definition.multiplier) {
        return {
            tone: FLIP_TONES.modifier,
            big: `×${definition.multiplier}`,
            label: 'Double',
            ariaLabel: `Times ${definition.multiplier}: doubles your numbers`,
        };
    }
    return {
        tone: FLIP_TONES.modifier,
        big: `+${definition.bonus}`,
        label: 'Bonus',
        ariaLabel: `Plus ${definition.bonus} bonus`,
    };
}

export function actionFace(action) {
    const Glyph = ACTION_GLYPHS[action];
    return {
        tone: FLIP_TONES[action] ?? FLIP_TONES.number,
        big: Glyph ? <Glyph /> : '?',
        label: actionName(action),
        ariaLabel: actionName(action),
    };
}

/**
 * The face for one card definition from view.definitions, or null (face down) for an unknown
 * one, so a card the client can't name still draws.
 */
export function faceForDefinition(definition) {
    if (!definition) {
        return null;
    }
    if (definition.kind === 'number') {
        return numberFace(definition.number);
    }
    if (definition.kind === 'modifier') {
        return modifierFace(definition);
    }
    if (definition.kind === 'action') {
        return actionFace(definition.action);
    }
    return null;
}

/** The face for a card key ('NUMBER_7', 'LOCK_IN') using the view's definitions. */
export function faceForKey(key, definitions) {
    return faceForDefinition(definitions?.[key]);
}
