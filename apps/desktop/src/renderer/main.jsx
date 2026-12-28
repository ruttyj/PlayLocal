// Fonts come with the page: it can't reach the network. launcher.css loads after ui-kit, whose surfaces it sizes.
import '@fontsource-variable/inter';
import '@fontsource/barlow-condensed/600.css';
import '@play/ui-kit/styles.css';
import './launcher.css';

import React from 'react';
import { createRoot } from 'react-dom/client';
import LauncherApp from './LauncherApp.jsx';

const root = createRoot(document.getElementById('root'));

// window.launcher comes from the preload; a page opened anywhere else has nothing to drive.
if (window.launcher) {
    root.render(
        <React.StrictMode>
            <LauncherApp launcher={window.launcher} />
        </React.StrictMode>,
    );
} else {
    root.render(<p className="muted">This page runs inside the Play launcher.</p>);
}
