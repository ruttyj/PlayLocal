// A special card's operation as the cards draw it. All are characters of the display font but the
// ×÷: no font has one sign for it, so it is drawn here. Sentences say ×÷ (specialLabel).
import { OPERATIONS, specialLabel } from '@play/game-playskip/special-cards';

/** × over ÷, as ± is + over −. In the font's units, 1000 to the em, down from the top of its numbers. */
function TimesOrDivideSymbol() {
    return (
        <svg className="pc-symbol" viewBox="0 0 438 700" aria-hidden="true">
            <path strokeWidth="94" d="M112 46 326 260M326 46 112 260" />
            <path strokeWidth="88" d="M24 520H414" />
            <circle cx="219" cy="400" r="50" />
            <circle cx="219" cy="640" r="50" />
        </svg>
    );
}

/** '×', or the drawing for ×÷. */
export function drawnSymbol(operation) {
    if (operation === 'TIMES_OR_DIVIDE') {
        return <TimesOrDivideSymbol />;
    }
    return OPERATIONS[operation].symbol;
}

/** '×3', or the drawing and the amount for a ×÷3. In one element, as the cards lay out their content in a grid. */
export function drawnLabel(special) {
    if (special.operation === 'TIMES_OR_DIVIDE') {
        return (
            <span className="pc-symbol-label">
                {drawnSymbol(special.operation)}
                {special.amount}
            </span>
        );
    }
    return specialLabel(special);
}

/** What a screen reader says for the card: '×3', and 'times or divide 3' for a ×÷3. */
export function spokenLabel(special) {
    if (special.operation === 'TIMES_OR_DIVIDE') {
        return `times or divide ${special.amount}`;
    }
    return specialLabel(special);
}
