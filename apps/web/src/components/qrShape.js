// The geometry of a QR code, split from its drawing so it can be tested without a DOM. The
// qrcode library only encodes; QrCode.jsx draws the result as dots and rounded "eyes".
import QRCode from 'qrcode';

// The three finder patterns ("eyes") are 7x7 modules in the top-left, top-right and
// bottom-left corners. They are drawn as shapes of their own, so their modules are skipped
// when collecting dots.
const FINDER_SIZE = 7;

function isInFinder(row, column, size) {
    const isTop = row < FINDER_SIZE;
    const isLeft = column < FINDER_SIZE;
    const isRight = column >= size - FINDER_SIZE;
    const isBottom = row >= size - FINDER_SIZE;
    return (isTop && isLeft) || (isTop && isRight) || (isBottom && isLeft);
}

/**
 * The shape of the QR code for `value`:
 *   { size, dots: [{ row, column }], finders: [{ row, column }] }
 * `size` is the side in modules, `dots` the dark modules outside the eyes, and `finders` the
 * top-left module of each 7x7 eye.
 *
 * Error correction is 'Q' (25% recoverable), a step above the usual 'M': round dots cover less
 * of each module than squares do, and a phone held up to another phone's screen meets glare.
 */
export function qrShape(value) {
    const { modules } = QRCode.create(value, { errorCorrectionLevel: 'Q' });
    const { size } = modules;

    const dots = [];
    for (let row = 0; row < size; row += 1) {
        for (let column = 0; column < size; column += 1) {
            const isDark = modules.get(row, column) === 1;
            if (isDark && !isInFinder(row, column, size)) {
                dots.push({ row, column });
            }
        }
    }

    const far = size - FINDER_SIZE;
    const finders = [
        { row: 0, column: 0 },
        { row: 0, column: far },
        { row: far, column: 0 },
    ];
    return { size, dots, finders };
}
