// The app shell: routes, the toaster, the reconnect banner and the host-link exchange.
import { Navigate, Route, Routes } from 'react-router-dom';
import { Toaster } from 'sonner';
import { ErrorBoundary } from '@/components/ErrorBoundary.jsx';
import { ReconnectBanner } from '@/components/ReconnectBanner.jsx';
import { useHostTokenExchange } from '@/identity/hostToken.js';
import { HomeRoute } from '@/routes/HomeRoute.jsx';
import { RoomRoute } from '@/routes/RoomRoute.jsx';

export function App() {
    useHostTokenExchange();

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
                        background: 'var(--ink-2)',
                        border: '1px solid var(--hair-2)',
                        color: 'var(--tx-0)',
                        fontFamily: 'var(--font-ui)',
                    },
                }}
            />
        </>
    );
}
