// The mute toggle that is always in the table's top bar (F2).
import { updateFeedbackSettings, useFeedbackSettings } from '@play/ui-kit';
import { SoundOffIcon, SoundOnIcon } from './icons.jsx';

export function SoundButton() {
    const { muted } = useFeedbackSettings();
    return (
        <button
            type="button"
            className="icon-btn"
            aria-pressed={muted}
            aria-label={muted ? 'Unmute sounds' : 'Mute sounds'}
            onClick={() => updateFeedbackSettings({ muted: !muted })}
        >
            {muted ? <SoundOffIcon /> : <SoundOnIcon />}
        </button>
    );
}
