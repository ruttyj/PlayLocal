// Big-moment presentation (F1, the cinematic preset for big moments):
//   MomentBanner      a headline banner along the top of the table, one at a time
//   FullScreenMoment  a moment over the whole screen (a win, a bust, a set completed), with an
//                     optional burst of rays and sparks
// Both show while their `moment` is set and leave when it goes null (a playback step ending);
// neither takes taps. Under reduced motion they only fade.
import { AnimatePresence, motion } from 'framer-motion';
import { transitions, useIsMotionReduced } from '../motion/presets.js';

const FADE = { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: transitions.fade };

// --- Banner ---------------------------------------------------------------------

/**
 * props: moment = { key, text, tone?, icon? } or null
 *   key    changes per moment (the next banner waits for the last to leave)
 *   tone?  'bad' | 'good' | 'gold' colours the border
 *   icon?  an element before the text (a small card, a glyph)
 * Absolutely placed: put it inside the table's positioned frame.
 */
export function MomentBanner({ moment }) {
    const reduced = useIsMotionReduced();
    let motionProps = {
        initial: { opacity: 0, y: -18, scale: 0.96 },
        animate: { opacity: 1, y: 0, scale: 1 },
        exit: { opacity: 0, y: -12 },
        transition: transitions.physical,
    };
    if (reduced) {
        motionProps = FADE;
    }

    return (
        <div aria-live="polite" className="pk-banner-host">
            <AnimatePresence mode="wait">
                {moment && (
                    <motion.div key={moment.key} className="pk-banner" data-tone={moment.tone} {...motionProps}>
                        {moment.icon}
                        <span className="pk-banner__text">{moment.text}</span>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}

// --- Full screen ------------------------------------------------------------------

const SPARK_COLORS = ['#ffd166', '#ff9f43', '#ff5a86', '#fff3c4', '#5fe0b0'];
const SPARK_COUNT = 26;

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
    return <div className="pk-sparks">{sparks}</div>;
}

// How the headline enters: a stamp slams down, the others pop with the cinematic spring.
function headlineMotion(look, reduced) {
    if (reduced) {
        return FADE;
    }
    if (look === 'stamp') {
        return {
            initial: { opacity: 0, scale: 2.2, rotate: -14 },
            animate: { opacity: 1, scale: 1, rotate: -8 },
            exit: { opacity: 0, scale: 0.9 },
            transition: transitions.physical,
        };
    }
    return {
        initial: { opacity: 0, scale: 0.6, y: 30 },
        animate: { opacity: 1, scale: 1, y: 0 },
        exit: { opacity: 0, scale: 1.08 },
        transition: transitions.cinematic,
    };
}

/**
 * props: moment = { key, title, detail?, tone?, look?, celebrate? } or null
 *   title       the headline ('Bust', 'Mia wins'); a string with '\n' breaks lines
 *   detail?     a smaller line under it
 *   tone?       a CSS colour for the glow, border and word (defaults to the accent)
 *   look?       'panel' (a framed card, default), 'word' (one huge word) or 'stamp' (a quick
 *               rubber stamp, no dimming)
 *   celebrate?  rays and sparks behind it (not under reduced motion)
 */
export function FullScreenMoment({ moment }) {
    const reduced = useIsMotionReduced();
    const look = moment?.look ?? 'panel';

    return (
        <AnimatePresence>
            {moment && (
                <motion.div
                    key={moment.key}
                    className="pk-moment"
                    data-look={look}
                    style={{ '--moment': moment.tone ?? 'var(--acc)' }}
                    aria-live="assertive"
                    {...FADE}
                >
                    {moment.celebrate && !reduced && <div className="pk-rays" />}
                    {moment.celebrate && !reduced && <Sparks />}
                    <motion.div className="pk-moment__headline" {...headlineMotion(look, reduced)}>
                        <div className="pk-moment__title">{moment.title}</div>
                        {moment.detail && <div className="pk-moment__detail">{moment.detail}</div>}
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );
}
