// Entry point. Fonts are self-hosted (A2: nothing is fetched from a font service through the
// tunnel), and the secrets a link can carry are taken off the URL before anything else reads it.
import '@fontsource-variable/inter';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import '@play/ui-kit/styles.css';
import './styles/app.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from './App.jsx';
import { captureHostTokenFromUrl } from './identity/hostToken.js';
import { captureResumeCodeFromUrl } from './identity/resumeCode.js';

captureHostTokenFromUrl();
captureResumeCodeFromUrl();

const queryClient = new QueryClient({
    defaultOptions: {
        queries: {
            retry: 1,
            refetchOnWindowFocus: false,
        },
    },
});

createRoot(document.getElementById('root')).render(
    <StrictMode>
        <QueryClientProvider client={queryClient}>
            <BrowserRouter>
                <App />
            </BrowserRouter>
        </QueryClientProvider>
    </StrictMode>,
);
