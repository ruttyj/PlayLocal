// The headline of the beat being played: a banner along the top of the table for every moment,
// and a full-screen moment (F1's cinematic preset) for your own bust and for any Lucky Seven.
import { AnimatePresence, motion } from 'framer-motion';
import { Card, transitions } from '@play/ui-kit';
import { ActionGlyph, faceForKey } from './faces.jsx';

const SPARK_COLORS = ['#ffd166', '#ff9f43', '#ff5a86', '#fff3c4', '#5fe0b0'];
const SPARK_COUNT = 26;

/** props: stepKey (changes per beat), moment (moments.describeStep or null), definitions, reduced */
export function MomentBanner({ stepKey, moment, definitions, reduced }) {
    let motionProps = { initial: { opacity: 0, y: -18, scale: 0.96 }, animate: { opacity: 1, y: 0, scale: 1 }, exit: { opacity: 0, y: -12 }, transition: transitions.physical };
    if (reduced) {
        motionProps = { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: transitions.fade };
    }

    return (
        <div aria-live="polite" className="pointer-events-none">
            {/* One banner at a time: the next waits for the last to leave. */}
            <AnimatePresence mode="wait">
                {moment && (
                    <motion.div key={stepKey} className="pf-banner" data-tone={moment.tone} {...motionProps}>
                        {moment.cardKey && <Card face={faceForKey(moment.cardKey, definitions)} size="xs" />}
                        {!moment.cardKey && moment.action && (
                            <span className="grid h-8 w-8 place-items-center rounded-full bg-ink-3 text-[22px] text-acc">
                                <ActionGlyph action={moment.action} />
                            </span>
                        )}
                        <span className="text-[14px] font-bold leading-tight">{moment.text}</span>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}

// Sparks thrown out from the middle in a fixed fan (no randomness, so renders are stable).
function Sparks() {
    const sparks = [];
    for (let index = 0; index < SPARK_COUNT; index += 1) {
        const angle = (index / SPARK_COUNT) * Math.PI * 2;
        const distance = 140 + (index % 5) * 38;
        sparks.push(
            <i
                key={index}
                style={{
                    background: SPARK_COLORS[index % SPARK_COLORS.length],
                    '--dx': `${Math.cos(angle) * distance}px`,
                    '--dy': `${Math.sin(angle) * distance}px`,
                    '--rot': `${index * 47}deg`,
                    animationDelay: `${(index % 4) * 0.05}s`,
                }}
            />,
        );
    }
    return <div className="pf-sparks">{sparks}</div>;
}

/** props: stepKey, kind ('bust' | 'lucky' | undefined), reduced, bonus (Lucky Seven points) */
export function CinemaMoment({ stepKey, kind, reduced, bonus }) {
    if (!kind) {
        return null;
    }
    if (kind === 'bust') {
        return (
            <div key={stepKey} className="pf-cinema" data-kind="bust" data-reduced={reduced ? '' : undefined} aria-hidden="true">
                <div className="pf-cinema__word">Bust</div>
            </div>
        );
    }
    return (
        <div key={stepKey} className="pf-cinema" data-kind="lucky" data-reduced={reduced ? '' : undefined} aria-hidden="true">
            {!reduced && <div className="pf-rays" />}
            {!reduced && <Sparks />}
            <div className="relative text-center">
                <div className="pf-cinema__word">
                    Lucky
                    <br />
                    Seven
                </div>
                {bonus > 0 && <div className="display mt-2 text-[34px] text-[#ffd166]">+{bonus}</div>}
            </div>
        </div>
    );
}
