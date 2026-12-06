// The headline of the beat being played, drawn with ui-kit's moments: a banner along the top of
// the table for every moment, and a full-screen moment (F1's cinematic preset) for your own bust
// and for any Lucky Seven. Also the card your own draw brings, shown large in the middle for its
// beat (other players' draws only fly into their line).
import { AnimatePresence, motion } from 'framer-motion';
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

// The drawn card pops up from below and turns face up, holds, then lifts away as the next beat
// begins (its flight into the line plays underneath).
const REVEAL_MOTION = {
    initial: { opacity: 0, scale: 0.45, y: 80, rotateY: 180 },
    animate: { opacity: 1, scale: 1, y: 0, rotateY: 0 },
    exit: { opacity: 0, scale: 0.85, y: -40 },
    transition: { type: 'spring', stiffness: 260, damping: 22 },
};

const SPARK_COLORS = ['#ffd166', '#ff9f43', '#fff3c4', '#ff5a86'];
const SPARK_COUNT = 18;

// Gold sparks thrown out from behind the card in a fixed fan (no randomness, stable renders).
function RevealSparks() {
    const sparks = [];
    for (let index = 0; index < SPARK_COUNT; index += 1) {
        const angle = (index / SPARK_COUNT) * Math.PI * 2;
        const distance = 120 + (index % 4) * 34;
        sparks.push(
            <i
                key={index}
                style={{
                    background: SPARK_COLORS[index % SPARK_COLORS.length],
                    '--dx': `${Math.cos(angle) * distance}px`,
                    '--dy': `${Math.sin(angle) * distance}px`,
                    animationDelay: `${0.35 + (index % 3) * 0.06}s`,
                }}
            />,
        );
    }
    return <div className="pf-reveal__sparks">{sparks}</div>;
}

/**
 * The card you just drew, large in the middle of the screen for its beat. A bust shakes the card,
 * turns it red and stamps it; a Lucky Seven lights it gold with rays and sparks. Skipped under
 * reduced motion, where beats are too short to hold it (the full-screen moment shows instead).
 * props: stepKey, draw (moments.describeDraw or null), definitions, reduced
 */
export function PlayFlipDrawReveal({ stepKey, draw, definitions, reduced }) {
    let shown = draw;
    if (reduced) {
        shown = null;
    }

    return (
        <AnimatePresence>
            {shown && (
                <motion.div key={stepKey} className="pf-reveal" data-outcome={shown.outcome ?? undefined} aria-hidden="true" {...REVEAL_MOTION}>
                    {shown.outcome === 'lucky' && <div className="pf-reveal__rays" />}
                    {shown.outcome === 'lucky' && <RevealSparks />}
                    <div className="pf-reveal__card">
                        <Card face={faceForKey(shown.cardKey, definitions)} size="xl" />
                        {shown.outcome === 'bust' && <div className="pf-reveal__stamp">Bust</div>}
                    </div>
                    <div className="pf-reveal__caption">{shown.caption}</div>
                </motion.div>
            )}
        </AnimatePresence>
    );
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
