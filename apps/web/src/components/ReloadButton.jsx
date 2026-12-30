// Reloads the page from the match's top bar. Browsers inside other apps (Messenger) may have no reload of their own.
import { ReloadIcon } from './icons.jsx';

export function ReloadButton() {
    return (
        <button
            type="button"
            className="icon-btn"
            aria-label="Reload game"
            title="Reload game"
            onClick={() => window.location.reload()}
        >
            <ReloadIcon />
        </button>
    );
}
