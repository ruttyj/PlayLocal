// The small "×3" on a player's stock pile: how many stock cards they have played this turn. It
// pops with each card and pulses until their turn ends.
import { motion } from 'framer-motion';
import { useMotionPreset } from '@play/ui-kit';
import { isStreak } from './moments.js';

const POP = {
    initial: { scale: 0.4 },
    animate: { scale: [0.4, 1.5, 1] },
    transition: { duration: 0.45, times: [0, 0.45, 1], ease: 'easeOut' },
};

/** props: run (moments.js), seat: whose stock pile this is. Nothing shows unless it is on a streak. */
export function StreakBadge({ run, seat }) {
    const { reduced } = useMotionPreset();
    if (run.seat !== seat || !isStreak(run)) {
        return null;
    }

    const popMotion = reduced ? undefined : POP;
    return (
        // Keyed by the count, so every card pops it again.
        <motion.span key={run.count} className="pc-streak" role="img" aria-label={`${run.count} stock cards this turn`} {...popMotion}>
            <span className="pc-streak__count" data-pulsing={reduced ? undefined : ''}>
                ×{run.count}
            </span>
        </motion.span>
    );
}
