// The app shell: routes, the toaster, the reconnect banner and the host-link exchange.
import { useEffect } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Toaster } from 'sonner';
import { useWakeLock } from '@play/ui-kit';
import { ErrorBoundary } from '@/components/ErrorBoundary.jsx';
import { ReconnectBanner } from '@/components/ReconnectBanner.jsx';
import { useHostTokenExchange } from '@/identity/hostToken.js';
import { HomeRoute } from '@/routes/HomeRoute.jsx';
import { RoomRoute } from '@/routes/RoomRoute.jsx';

/**
 * Lets a toast's button be used while a sheet is open. The sheet closes on a tap outside it and
 * takes back any focus that leaves it; it listens for both on the document, so for a toast these
 * events end at the body. (Alt+T moves the focus to the toasts.)
 */
export function useToastsOverSheets() {
    useEffect(() => {
        function keepFromSheets(event) {
            // A focusout comes from what loses the focus; where it goes is the related target.
            const element = event.type === 'focusout' ? event.relatedTarget : event.target;
            if (element?.closest('[data-sonner-toaster]')) {
                event.stopPropagation();
            }
        }

        const eventTypes = ['pointerdown', 'focusin', 'focusout'];
        for (const type of eventTypes) {
            document.body.addEventListener(type, keepFromSheets);
        }
        return () => {
            for (const type of eventTypes) {
                document.body.removeEventListener(type, keepFromSheets);
            }
        };
    }, []);
}

export function App() {
    useHostTokenExchange();
    useToastsOverSheets();
    useWakeLock();

    return (
        <>
            <ReconnectBanner />
            {/* The match screen has its own boundary round the table; this one catches the rest. */}
            <ErrorBoundary>
                <Routes>
                    <Route path="/" element={<HomeRoute />} />
                    <Route path="/r/:code" element={<RoomRoute />} />
                    <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
            </ErrorBoundary>
            <Toaster
                theme="dark"
                position="top-center"
                offset="calc(env(safe-area-inset-top) + 12px)"
                toastOptions={{
                    style: {
                        background: 'var(--glass-fill), var(--ink-2)',
                        border: '1px solid transparent',
                        boxShadow: 'var(--glass-shadow)',
                        color: 'var(--tx-0)',
                        fontFamily: 'var(--font-ui)',
                        // An open sheet turns taps off for the rest of the page.
                        pointerEvents: 'auto',
                    },
                }}
            />
        </>
    );
}
