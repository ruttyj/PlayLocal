// Display names as people type them.

// A lowercase letter that starts a word: at the start, or after a space or hyphen.
// 'mary-jane o'brien' -> matches the m, the j and the o (not the b after the apostrophe).
const WORD_START = /(^|[\s-])(\p{Ll})/gu;

/**
 * Capitalises the first letter of each word and leaves the rest as typed, so 'mia' becomes
 * 'Mia' while 'McKay' and 'DJ' stay as they are. The result is always the same length as the
 * input (a letter whose capital is longer, like 'ß' -> 'SS', is left alone), so the field can
 * keep the caret where it was.
 */
export function capitalizeWords(text) {
    return text.replace(WORD_START, (match, before, letter) => {
        const capital = letter.toUpperCase();
        if (capital.length !== letter.length) {
            return match;
        }
        return before + capital;
    });
}
