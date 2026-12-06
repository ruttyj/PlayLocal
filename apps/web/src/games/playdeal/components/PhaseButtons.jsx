// The turn's two round buttons beside the hand, after the original PlayDeal: a large white ring
// that moves the turn on (Draw, Discard, End turn, or a dimmed "Waiting on Mia" out of turn),
// and a small white disc on its lower left that turns auto-end on and off (useAutoEndTurn).
//
// The ring stays clickable while dimmed, as the original's did, so a tap says why with a sound
// instead of doing nothing.
import { playFeedbackSound } from '@play/ui-kit';
import { Sound } from '../cues.js';

// --- Icons -------------------------------------------------------------------------

function DrawIcon() {
    return (
        <svg viewBox="0 0 48 48" aria-hidden="true">
            <rect x="9" y="6" width="22" height="30" rx="3" fill="none" stroke="currentColor" strokeWidth="3" />
            <rect x="17" y="12" width="22" height="30" rx="3" fill="currentColor" />
            <path d="M28 20v13m-5-5 5 5 5-5" fill="none" stroke="#121726" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
    );
}

function DiscardIcon() {
    return (
        <svg viewBox="0 0 48 48" aria-hidden="true">
            <rect x="12" y="7" width="24" height="34" rx="3" fill="none" stroke="currentColor" strokeWidth="3" />
            <path d="M18 18l12 12m0-12L18 30" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
        </svg>
    );
}

// Material Design's "autorenew" and "close" (Apache 2.0), the original's toggle icons.
function AutoIcon() {
    return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <path
                fill="currentColor"
                d="M12 6v3l4-4-4-4v3c-4.42 0-8 3.58-8 8 0 1.57.46 3.03 1.24 4.26L6.7 14.8A5.87 5.87 0 0 1 6 12c0-3.31 2.69-6 6-6zm6.76 1.74L17.3 9.2c.44.84.7 1.79.7 2.8 0 3.31-2.69 6-6 6v-3l-4 4 4 4v-3c4.42 0 8-3.58 8-8 0-1.57-.46-3.03-1.24-4.26z"
            />
        </svg>
    );
}

function CloseIcon() {
    return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
            <path fill="currentColor" d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
        </svg>
    );
}

function RingContents({ kind, label }) {
    if (kind === 'draw') {
        return (
            <>
                <DrawIcon />
                <span className="pd-ring__caption">Draw</span>
            </>
        );
    }
    if (kind === 'discard') {
        return (
            <>
                <DiscardIcon />
                <span className="pd-ring__caption">Discard</span>
            </>
        );
    }
    if (kind === 'endTurn') {
        return (
            <span className="pd-ring__words">
                End
                <br />
                turn
            </span>
        );
    }
    return <span className="pd-ring__waiting">{label}</span>;
}

// --- Buttons -----------------------------------------------------------------------

// Hover sounds only for a mouse: a touch "hovers" on every tap, just before the click.
function playHoverSound(event) {
    if (event.pointerType === 'mouse') {
        playFeedbackSound(Sound.BUTTON_HOVER);
    }
}

/**
 * action: { kind: 'draw' | 'discard' | 'endTurn' | 'waiting', label, title, disabled, pulse,
 * onClick }. label is the waiting text and the button's accessible name.
 */
function PhaseRing({ action, isSending }) {
    function handleClick() {
        if (action.disabled) {
            playFeedbackSound(Sound.BUTTON_DENIED);
            return;
        }
        if (isSending) {
            return;
        }
        playFeedbackSound(Sound.BUTTON_CLICK);
        action.onClick();
    }

    return (
        <button
            type="button"
            className="pd-ring"
            data-kind={action.kind}
            data-pulse={action.pulse && !action.disabled ? '' : undefined}
            aria-disabled={action.disabled ? 'true' : undefined}
            aria-label={action.label}
            title={action.title}
            onPointerEnter={playHoverSound}
            onClick={handleClick}
        >
            <RingContents kind={action.kind} label={action.label} />
        </button>
    );
}

function AutoEndToggle({ isOn, onToggle }) {
    const title = isOn ? 'Disable auto-end turn' : 'Enable auto-end turn';

    function handleClick() {
        playFeedbackSound(Sound.BUTTON_CLICK);
        onToggle();
    }

    return (
        <button
            type="button"
            className="pd-auto-end"
            aria-pressed={isOn}
            aria-label="Auto-end turn"
            title={title}
            onPointerEnter={playHoverSound}
            onClick={handleClick}
        >
            {isOn ? <AutoIcon /> : <CloseIcon />}
        </button>
    );
}

/**
 * props: action (see PhaseRing), autoEnd: { isOn, onToggle } or null to hide the toggle (a
 * spectator, or before the deal), isSending
 */
export function PhaseButtons({ action, autoEnd, isSending }) {
    return (
        <div className="pd-phase" role="group" aria-label="Turn">
            <PhaseRing action={action} isSending={isSending} />
            {autoEnd && <AutoEndToggle isOn={autoEnd.isOn} onToggle={autoEnd.onToggle} />}
        </div>
    );
}
