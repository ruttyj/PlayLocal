// A number that counts up (or down) to its new value, for scores and totals; it jumps straight
// there under reduced motion.
import { useEffect, useRef, useState } from 'react';
import { animate } from 'framer-motion';
import { useIsMotionReduced } from '../motion/presets.js';

const COUNT_SECONDS = 0.55;

/** props: value, className?, style?, plus any span attributes (data-*, aria-*) */
export function AnimatedNumber({ value, className = '', style, ...rest }) {
    const reduced = useIsMotionReduced();
    const [shown, setShown] = useState(value);
    const fromRef = useRef(value);

    useEffect(() => {
        if (reduced) {
            fromRef.current = value;
            setShown(value);
            return undefined;
        }
        const controls = animate(fromRef.current, value, {
            duration: COUNT_SECONDS,
            ease: 'easeOut',
            onUpdate: (latest) => {
                fromRef.current = latest;
                setShown(Math.round(latest));
            },
        });
        return () => controls.stop();
    }, [value, reduced]);

    return (
        <span className={`pk-number ${className}`.trim()} style={style} {...rest}>
            {shown}
        </span>
    );
}
