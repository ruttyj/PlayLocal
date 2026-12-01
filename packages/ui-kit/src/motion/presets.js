// Motion presets (F1): "physical" for everyday moves, "cinematic" for big moments (a set
// completed, a bust, a win), and a reduced preset that swaps movement for short fades.
import { useReducedMotion } from 'framer-motion';
import { useFeedbackSettings } from '../feedback/settings.js';

// Timings for card flights, in ms. Reduced flights don't travel: they fade in place.
export const MOTION_PRESETS = {
    physical: { duration: 320, stagger: 60 },
    bigMoment: { duration: 450, stagger: 90 },
    reduced: { duration: 0, stagger: 0 },
};

// framer-motion transitions to pass as `transition`.
export const transitions = {
    // A card being moved by a hand: quick, with a little weight at the end.
    physical: { type: 'spring', stiffness: 520, damping: 34, mass: 0.9 },
    // Panels, sheets and layout shifts.
    panel: { type: 'spring', stiffness: 420, damping: 38 },
    // Big moments: slower, with overshoot.
    cinematic: { type: 'spring', stiffness: 240, damping: 18, mass: 1.1 },
    // What every movement becomes under reduced motion.
    fade: { duration: 0.15, ease: 'easeOut' },
};

// Variants for common entrances. Each has a reduced twin that only fades.
export const variants = {
    rise: {
        hidden: { opacity: 0, y: 16 },
        shown: { opacity: 1, y: 0 },
    },
    pop: {
        hidden: { opacity: 0, scale: 0.85 },
        shown: { opacity: 1, scale: 1 },
    },
    fade: {
        hidden: { opacity: 0 },
        shown: { opacity: 1 },
    },
};

/**
 * Whether motion should be reduced: the viewer's setting ('reduced' or 'full') wins, and
 * 'system' (the default) follows prefers-reduced-motion.
 */
export function useIsMotionReduced() {
    const systemPrefersReduced = useReducedMotion();
    const { motion } = useFeedbackSettings();
    if (motion === 'reduced') {
        return true;
    }
    if (motion === 'full') {
        return false;
    }
    return Boolean(systemPrefersReduced);
}

/**
 * The motion to use right now: { reduced, flight, transition, variant(name) }.
 * `kind` is 'physical' (default) or 'cinematic'.
 */
export function useMotionPreset(kind = 'physical') {
    const reduced = useIsMotionReduced();
    if (reduced) {
        return {
            reduced,
            flight: MOTION_PRESETS.reduced,
            transition: transitions.fade,
            variant: () => variants.fade,
        };
    }

    const isCinematic = kind === 'cinematic';
    return {
        reduced,
        flight: isCinematic ? MOTION_PRESETS.bigMoment : MOTION_PRESETS.physical,
        transition: isCinematic ? transitions.cinematic : transitions.physical,
        variant: (name) => variants[name] ?? variants.fade,
    };
}
