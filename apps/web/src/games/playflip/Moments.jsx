// The headline of the beat being played, drawn with ui-kit's moments: a banner along the top of
// the table for every moment, and a full-screen moment (F1's cinematic preset) for your own bust
// and for any Lucky Seven.
import { Card, FullScreenMoment, MomentBanner } from '@play/ui-kit';
import { ActionGlyph, faceForKey } from './faces.jsx';

const LUCKY_GOLD = '#ffd166';

// moments.describeStep tones -> the banner's border tones.
const BANNER_TONES = { bad: 'bad', lucky: 'gold', ok: 'good', life: 'good' };

function bannerIcon(moment, definitions) {
    if (moment.cardKey) {
        return <Card face={faceForKey(moment.cardKey, definitions)} size="xs" />;
    }
    if (moment.action) {
        return (
            <span className="grid h-8 w-8 place-items-center rounded-full bg-ink-3 text-[22px] text-acc">
                <ActionGlyph action={moment.action} />
            </span>
        );
    }
    return null;
}

/** props: stepKey (changes per beat), moment (moments.describeStep or null), definitions */
export function PlayFlipBanner({ stepKey, moment, definitions }) {
    let banner = null;
    if (moment) {
        banner = { key: stepKey, text: moment.text, tone: BANNER_TONES[moment.tone], icon: bannerIcon(moment, definitions) };
    }
    return <MomentBanner moment={banner} />;
}

/** props: stepKey, kind ('bust' | 'lucky' | undefined), bonus (Lucky Seven points) */
export function PlayFlipCinema({ stepKey, kind, bonus }) {
    let moment = null;
    if (kind === 'bust') {
        moment = { key: stepKey, title: 'Bust', look: 'word', tone: 'var(--bad)' };
    } else if (kind === 'lucky') {
        let detail;
        if (bonus > 0) {
            detail = `+${bonus}`;
        }
        moment = { key: stepKey, title: 'Lucky\nSeven', detail, look: 'word', tone: LUCKY_GOLD, celebrate: true };
    }
    return <FullScreenMoment moment={moment} />;
}
