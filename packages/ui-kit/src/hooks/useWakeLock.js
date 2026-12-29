// Keeps the device's screen on while the page is showing, for the whole life of the component that
// calls it: each app calls it once, at its root. Browsers without the Screen Wake Lock API, and pages
// not served over HTTPS or from localhost, just let the screen sleep as usual.
import { useEffect } from 'react';

export function useWakeLock() {
    useEffect(() => {
        if (!navigator.wakeLock) {
            return undefined;
        }

        let isMounted = true;
        let isAsking = false;
        let lock = null;

        async function keepAwake() {
            const isHeld = lock !== null && !lock.released;
            if (!isMounted || isAsking || isHeld || document.visibilityState !== 'visible') {
                return;
            }

            isAsking = true;
            try {
                lock = await navigator.wakeLock.request('screen');
                if (isMounted) {
                    lock.addEventListener('release', keepAwake);
                } else {
                    await lock.release();
                }
            } catch {
                // Refused, by a battery saver for example. The next tap or return to the page asks again.
            } finally {
                isAsking = false;
            }
        }

        keepAwake();
        // Hiding the page releases the lock.
        document.addEventListener('visibilitychange', keepAwake);
        // Some browsers only grant it after a tap.
        document.addEventListener('click', keepAwake);
        return () => {
            isMounted = false;
            document.removeEventListener('visibilitychange', keepAwake);
            document.removeEventListener('click', keepAwake);
            lock?.release().catch(() => {});
        };
    }, []);
}
