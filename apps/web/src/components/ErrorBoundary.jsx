// Catches a render error below it and shows a way out instead of a blank page. Without one, a
// single bad render (a table handed a view it can't draw) unmounts the whole app.
import { Component } from 'react';

function CrashNotice() {
    return (
        <div className="glass flex flex-col items-center gap-3 p-5 text-center" role="alert">
            <h2 className="display text-[26px] leading-tight">Something went wrong</h2>
            <p className="max-w-[320px] text-sm text-tx-1">
                This screen hit a problem it couldn&apos;t draw. Reloading picks up where the room is now.
            </p>
            <button type="button" className="btn-primary w-full max-w-[320px]" onClick={() => window.location.reload()}>
                Reload
            </button>
        </div>
    );
}

/** Renders its children, or the reload notice once any of them has thrown while rendering. */
export class ErrorBoundary extends Component {
    state = { hasFailed: false };

    static getDerivedStateFromError() {
        return { hasFailed: true };
    }

    render() {
        if (this.state.hasFailed) {
            return <CrashNotice />;
        }
        return this.props.children;
    }
}
