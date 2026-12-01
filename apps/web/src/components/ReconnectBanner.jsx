// A strip at the top while the live connection is down after having been up: a phone that slept,
// a tunnel that blinked. The socket reconnects by itself; this only says so.
import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { transitions } from '@play/ui-kit';
import { useRoomStore } from '@/realtime/roomStore.js';

function useBrowserOnline() {
    const [isOnline, setIsOnline] = useState(() => globalThis.navigator?.onLine ?? true);
    useEffect(() => {
        const update = () => setIsOnline(navigator.onLine);
        window.addEventListener('online', update);
        window.addEventListener('offline', update);
        return () => {
            window.removeEventListener('online', update);
            window.removeEventListener('offline', update);
        };
    }, []);
    return isOnline;
}

export function ReconnectBanner() {
    const connection = useRoomStore((state) => state.connection);
    const wasConnected = useRoomStore((state) => state.wasConnected);
    const isOnline = useBrowserOnline();

    const isDown = (wasConnected && connection !== 'open') || !isOnline;
    let message = 'Reconnecting…';
    if (!isOnline) {
        message = 'You\'re offline. We\'ll reconnect when you\'re back.';
    }

    return (
        <AnimatePresence>
            {isDown && (
                <motion.div
                    role="status"
                    aria-live="polite"
                    className="fixed inset-x-0 top-0 z-50 flex justify-center px-3"
                    style={{ paddingTop: 'calc(env(safe-area-inset-top) + 6px)' }}
                    initial={{ y: -60, opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    exit={{ y: -60, opacity: 0 }}
                    transition={transitions.panel}
                >
                    <div className="flex items-center gap-2 rounded-full border border-warn/40 bg-ink-2/95 px-4 py-2 text-sm font-semibold text-warn shadow-raised">
                        <span className="h-2 w-2 animate-pulse rounded-full bg-warn" aria-hidden="true" />
                        {message}
                    </div>
                </motion.div>
            )}
        </AnimatePresence>
    );
}
