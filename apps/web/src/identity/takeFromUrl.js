/**
 * Takes a secret off the address bar, so it isn't shared by copying the URL or left in history.
 * Returns its value, or null when the URL has none. Call it before the router reads the URL.
 */
export function takeFromUrl(param, location = globalThis.location, history = globalThis.history) {
    const url = new URL(location.href);
    const value = url.searchParams.get(param);
    if (!value) {
        return null;
    }

    url.searchParams.delete(param);
    history.replaceState(history.state, '', `${url.pathname}${url.search}${url.hash}`);
    return value;
}
