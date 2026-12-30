// The top bar of every screen: an optional back button, a title with a subtitle, and actions.
import { BackIcon } from './icons.jsx';

export function TopBar({ title, subtitle, onBack, backLabel = 'Back', children }) {
    return (
        <header className="flex h-11 flex-none items-center gap-2.5 max-[420px]:gap-1">
            {onBack && (
                <button type="button" className="icon-btn" aria-label={backLabel} onClick={onBack}>
                    <BackIcon />
                </button>
            )}
            <div className="min-w-0 flex-1">
                <h1 className="truncate text-[17px] font-bold leading-tight">{title}</h1>
                {subtitle && <p className="truncate text-xs text-tx-2">{subtitle}</p>}
            </div>
            {children}
        </header>
    );
}
