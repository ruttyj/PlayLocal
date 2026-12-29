// Full screen for the match, from its top bar. Browsers that can't do it (iPhones, mostly) get no button.
import { useEffect, useState } from 'react';
import { ExitFullScreenIcon, FullScreenIcon } from './icons.jsx';

function isFullScreenNow() {
    return Boolean(document.fullscreenElement);
}

async function toggleFullScreen() {
    try {
        if (isFullScreenNow()) {
            await document.exitFullscreen();
        } else {
            // The whole page, so that sheets and toasts still show over the table.
            await document.documentElement.requestFullscreen();
        }
    } catch {
        // Refused by the browser: the page stays as it is, and so does the button.
    }
}

export function FullScreenButton() {
    const [isFullScreen, setIsFullScreen] = useState(isFullScreenNow);

    // Esc and the back gesture leave full screen without the button.
    useEffect(() => {
        const update = () => setIsFullScreen(isFullScreenNow());
        document.addEventListener('fullscreenchange', update);
        return () => document.removeEventListener('fullscreenchange', update);
    }, []);

    if (!document.fullscreenEnabled) {
        return null;
    }

    const label = isFullScreen ? 'Exit full screen' : 'Full screen';
    return (
        <button
            type="button"
            // A finger gets 44px, more than the circle shows.
            className="icon-btn relative before:absolute before:-inset-1 before:content-['']"
            aria-label={label}
            title={label}
            onClick={toggleFullScreen}
        >
            {isFullScreen ? <ExitFullScreenIcon /> : <FullScreenIcon />}
        </button>
    );
}
