// The bottom sheet every flow uses (name entry, game picker, invite, rules, payment): Radix
// Dialog for focus trapping, Escape and screen-reader semantics; framer-motion for the slide and
// drag-down-to-close. Under reduced motion it fades instead of sliding. It renders in a portal,
// so it takes the accent of the GameTheme it is opened from (useGameAccent) explicitly.
import { useRef } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { AnimatePresence, motion, useDragControls } from 'framer-motion';
import { transitions, useIsMotionReduced } from '../motion/presets.js';
import { useGameAccent } from './GameTheme.jsx';

// Dragged further than this (px) or flicked faster than this (px/s), the sheet closes.
const CLOSE_DISTANCE_PX = 110;
const CLOSE_VELOCITY = 600;

function sheetMotion(reduced) {
    if (reduced) {
        return {
            initial: { opacity: 0 },
            animate: { opacity: 1 },
            exit: { opacity: 0 },
            transition: transitions.fade,
        };
    }
    return {
        initial: { y: '100%' },
        animate: { y: 0 },
        exit: { y: '100%' },
        transition: transitions.panel,
    };
}

/**
 * props:
 *   open, onOpenChange(open)   controlled, as Radix Dialog
 *   title                      required for screen readers (drawn as the sheet heading)
 *   description?               a line under the title
 *   dismissible                false keeps it open on scrim tap, Escape and drag (the name
 *                              sheet, which you can't skip)
 *   footer?                    pinned under the scrolling body (primary buttons)
 */
export function Sheet({ open, onOpenChange, title, description, dismissible = true, footer, children }) {
    const reduced = useIsMotionReduced();
    const accent = useGameAccent();
    // Dragging starts only from the handle, so the body still scrolls by touch.
    const dragControls = useDragControls();
    const canDrag = dismissible && !reduced;
    // Closing gives the focus back to what opened the sheet: Radix only does so for its own trigger.
    const openerRef = useRef(null);

    const rememberOpener = () => {
        openerRef.current = document.activeElement;
    };

    const returnFocus = (event) => {
        event.preventDefault();
        // It may be somewhere new already, on purpose.
        if (document.activeElement === document.body) {
            openerRef.current?.focus({ preventScroll: true });
        }
    };

    const requestClose = () => {
        if (dismissible) {
            onOpenChange(false);
        }
    };

    const handleDragEnd = (event, info) => {
        const isFarEnough = info.offset.y > CLOSE_DISTANCE_PX;
        const isFastEnough = info.velocity.y > CLOSE_VELOCITY;
        if (isFarEnough || isFastEnough) {
            requestClose();
        }
    };

    const preventIfFixed = (event) => {
        if (!dismissible) {
            event.preventDefault();
        }
    };

    return (
        <Dialog.Root open={open} onOpenChange={onOpenChange}>
            <AnimatePresence>
                {open && (
                    <Dialog.Portal forceMount>
                        <Dialog.Overlay asChild forceMount>
                            <motion.div
                                className="pk-sheet-scrim"
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0 }}
                                transition={transitions.fade}
                            />
                        </Dialog.Overlay>
                        <Dialog.Content
                            asChild
                            forceMount
                            onOpenAutoFocus={rememberOpener}
                            onCloseAutoFocus={returnFocus}
                            onEscapeKeyDown={preventIfFixed}
                            onPointerDownOutside={preventIfFixed}
                            onInteractOutside={preventIfFixed}
                        >
                            <motion.div
                                className="pk-sheet"
                                style={accent ?? undefined}
                                {...sheetMotion(reduced)}
                                drag={canDrag ? 'y' : false}
                                dragControls={dragControls}
                                dragListener={false}
                                dragConstraints={{ top: 0, bottom: 0 }}
                                dragElastic={{ top: 0, bottom: 0.6 }}
                                onDragEnd={handleDragEnd}
                            >
                                <div
                                    className="pk-sheet__handle"
                                    aria-hidden="true"
                                    onPointerDown={(event) => canDrag && dragControls.start(event)}
                                />
                                <Dialog.Title className="pk-sheet__title">{title}</Dialog.Title>
                                {description ? (
                                    <Dialog.Description className="pk-sheet__description">{description}</Dialog.Description>
                                ) : (
                                    <Dialog.Description className="pk-sr-only">{title}</Dialog.Description>
                                )}
                                <div className="pk-sheet__body">{children}</div>
                                {footer && <div style={{ marginTop: 14 }}>{footer}</div>}
                            </motion.div>
                        </Dialog.Content>
                    </Dialog.Portal>
                )}
            </AnimatePresence>
        </Dialog.Root>
    );
}
