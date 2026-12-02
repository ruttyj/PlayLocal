// Whether a CSS media query matches, following changes: for tables that pick card sizes or
// layouts by screen shape ('(min-height: 760px)').
import { useEffect, useState } from 'react';

function readMediaQuery(query) {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
        return false;
    }
    return window.matchMedia(query).matches;
}

export function useMediaQuery(query) {
    const [matches, setMatches] = useState(() => readMediaQuery(query));

    useEffect(() => {
        if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
            return undefined;
        }
        const list = window.matchMedia(query);
        const update = () => setMatches(list.matches);
        update();
        list.addEventListener('change', update);
        return () => list.removeEventListener('change', update);
    }, [query]);

    return matches;
}
