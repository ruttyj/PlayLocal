// Drag a card onto a glowing place, as well as tapping it then tapping the place (G1). The kit
// knows nothing about moves: the table says what a pick-up and a drop mean.
//
// How it fits together:
//   - a draggable card's wrapper spreads drag.handleProps(id)
//   - every place that can glow carries dropTargetProps(key) next to its data-targetable
//   - the table renders <DragGhost drag={drag} renderCard={...} /> once
//
// A press becomes a drag once the pointer travels DRAG_THRESHOLD_PX, so a plain tap still
// taps. At pick-up the table selects the card (its places start glowing); while dragging, the
// glowing place under the pointer is marked data-drop-hover; at release the table gets the key
// of that place, or null for anywhere else. Escape cancels, which also drops with null.
//
// The browser never pans from a draggable card (ui-kit.css), as it would take the pointer away
// in the middle of a drag. So a finger moving sideways along a hand that scrolls is scrolled here,
// and picks the card up once it leaves the hand.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, useMotionValue } from 'framer-motion';
import { useGameAccent } from '../components/GameTheme.jsx';

const DRAG_THRESHOLD_PX = 6;
const DROP_KEY_ATTRIBUTE = 'data-drop-key';
const HOVER_ATTRIBUTE = 'data-drop-hover';
// Only places that glow take a drop, the same places a tap would go to.
const DROP_TARGET_SELECTOR = `[${DROP_KEY_ATTRIBUTE}][data-targetable]`;
const SCROLLING_HAND_SELECTOR = '.pk-hand[data-scrolls]';

/** The attribute that makes an element a place a card can be dropped on (when it glows). */
export function dropTargetProps(key) {
    return { [DROP_KEY_ATTRIBUTE]: key };
}

// --- Finding the place under the pointer ---------------------------------------------

/** The glowing drop target at a viewport point, or null. The ghost lets the pointer through. */
export function dropTargetAt(clientX, clientY) {
    if (typeof document === 'undefined' || !document.elementFromPoint) {
        return null;
    }
    const element = document.elementFromPoint(clientX, clientY);
    if (!element) {
        return null;
    }
    return element.closest(DROP_TARGET_SELECTOR);
}

function markHover(press, element) {
    if (press.hoverElement === element) {
        return;
    }
    if (press.hoverElement) {
        press.hoverElement.removeAttribute(HOVER_ATTRIBUTE);
    }
    if (element) {
        element.setAttribute(HOVER_ATTRIBUTE, '');
    }
    press.hoverElement = element;
}

// The click that follows a drag's release would land on whatever is under the pointer (or the
// common ancestor of the card and the drop target) and tap it a second time.
function swallowNextClick() {
    const stop = (event) => {
        event.stopPropagation();
        event.preventDefault();
    };
    window.addEventListener('click', stop, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', stop, { capture: true }), 0);
}

function hasPassedThreshold(press, event) {
    const distance = Math.hypot(event.clientX - press.startX, event.clientY - press.startY);
    return distance >= DRAG_THRESHOLD_PX;
}

// --- Scrolling a hand too wide for the screen -----------------------------------------------

/** The hand to scroll when a finger moves sideways from this card, or null. A mouse always drags. */
function scrollingHandOf(event) {
    if (event.pointerType === 'mouse') {
        return null;
    }
    return event.currentTarget.closest(SCROLLING_HAND_SELECTOR);
}

function isScrollingHand(press, event) {
    if (!press.hand) {
        return false;
    }

    const { top, bottom } = press.hand.getBoundingClientRect();
    const isInHand = event.clientY >= top && event.clientY <= bottom;
    const isSideways = Math.abs(event.clientX - press.startX) > Math.abs(event.clientY - press.startY);
    return isInHand && (press.hasScrolled || isSideways);
}

function scrollHand(press, event) {
    press.hasScrolled = true;
    press.hand.scrollLeft = press.startScrollLeft - (event.clientX - press.startX);
}

// --- A press, from pointer down to release ------------------------------------------------

/**
 * Reads the card element's untransformed width (offsetWidth ignores the fan's tilt) and where
 * on it the pointer grabbed, so the ghost is drawn the same size and held at the same spot.
 */
function measureGrab(wrapper, event) {
    const cardElement = wrapper.querySelector('.pk-card') ?? wrapper;
    const rect = cardElement.getBoundingClientRect();
    return {
        width: cardElement.offsetWidth || rect.width,
        offsetX: event.clientX - rect.left,
        offsetY: event.clientY - rect.top,
    };
}

function startDrag(press, controls) {
    press.isDragging = true;
    controls.handlers().onPickUp?.(press.id);
    controls.setDragging({ id: press.id, width: press.grab.width });
}

function movePress(press, event, controls) {
    if (!press.isDragging) {
        if (!hasPassedThreshold(press, event)) {
            return;
        }
        if (isScrollingHand(press, event)) {
            scrollHand(press, event);
            return;
        }
        startDrag(press, controls);
    }

    controls.x.set(event.clientX - press.grab.offsetX);
    controls.y.set(event.clientY - press.grab.offsetY);
    markHover(press, dropTargetAt(event.clientX, event.clientY));
}

function endPress(press, dropKey, controls) {
    markHover(press, null);
    controls.end();
    if (press.isDragging || press.hasScrolled) {
        swallowNextClick();
    }
    if (!press.isDragging) {
        return;
    }

    controls.setDragging(null);
    controls.handlers().onDrop?.(dropKey, press.id);
}

function releasePress(press, event, controls) {
    const target = dropTargetAt(event.clientX, event.clientY);
    const dropKey = target ? target.getAttribute(DROP_KEY_ATTRIBUTE) : null;
    endPress(press, dropKey, controls);
}

/** Listens on the window for the rest of a press; returns the function that stops listening. */
function listenToPress(press, controls) {
    const onMove = (event) => {
        if (event.pointerId === press.pointerId) {
            movePress(press, event, controls);
        }
    };
    const onUp = (event) => {
        if (event.pointerId === press.pointerId) {
            releasePress(press, event, controls);
        }
    };
    // The browser took the pointer over (a scroll began): nothing was dropped.
    const onCancel = (event) => {
        if (event.pointerId === press.pointerId) {
            endPress(press, null, controls);
        }
    };
    // A new first finger means this press is over, but its release never came (its card was taken off
    // the page, say). Left open, it would block every drag after it.
    const onNextPress = (event) => {
        if (event.isPrimary) {
            endPress(press, null, controls);
        }
    };
    const onKey = (event) => {
        if (event.key === 'Escape') {
            endPress(press, null, controls);
        }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    // Capturing, so it runs before the next card's own press begins and never sees the press that started this.
    window.addEventListener('pointerdown', onNextPress, { capture: true });
    window.addEventListener('keydown', onKey);
    return () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
        window.removeEventListener('pointerdown', onNextPress, { capture: true });
        window.removeEventListener('keydown', onKey);
    };
}

// --- The hook -------------------------------------------------------------------------------

/**
 * options:
 *   onPickUp(id)          a drag has begun on card `id` (select it so its places glow)
 *   onDrop(dropKey, id)   released: dropKey is the glowing place's key, or null for elsewhere
 * Returns:
 *   handleProps(id)       props for the element wrapping a draggable card
 *   dragging              { id, width } while a card is being dragged, else null
 *   x, y                  motion values: where the ghost's top-left corner is
 * The latest options are always used, so a drop sees the selection the pick-up made.
 */
export function useCardDrag({ onPickUp, onDrop }) {
    const [dragging, setDragging] = useState(null);
    const x = useMotionValue(0);
    const y = useMotionValue(0);
    const handlersRef = useRef({ onPickUp, onDrop });
    handlersRef.current = { onPickUp, onDrop };
    const stopListeningRef = useRef(null);

    useEffect(() => () => stopListeningRef.current?.(), []);

    const controls = {
        x,
        y,
        setDragging,
        handlers: () => handlersRef.current,
        end: () => {
            stopListeningRef.current?.();
            stopListeningRef.current = null;
        },
    };

    function beginPress(event, id) {
        const isMainButton = event.button === 0;
        if (!isMainButton || stopListeningRef.current) {
            return;
        }

        const grab = measureGrab(event.currentTarget, event);
        const hand = scrollingHandOf(event);
        const press = {
            id,
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            grab,
            hand,
            startScrollLeft: hand?.scrollLeft ?? 0,
            hasScrolled: false,
            isDragging: false,
            hoverElement: null,
        };
        x.set(event.clientX - grab.offsetX);
        y.set(event.clientY - grab.offsetY);
        stopListeningRef.current = listenToPress(press, controls);
    }

    function handleProps(id) {
        return {
            'data-draggable': '',
            'data-dragging': dragging?.id === id ? '' : undefined,
            onPointerDown: (event) => beginPress(event, id),
        };
    }

    return { handleProps, dragging, x, y };
}

// --- The ghost --------------------------------------------------------------------------------

/**
 * The card following the pointer while it is dragged, drawn above everything (in a portal, so
 * the game's accent is passed on as it is for sheets).
 * props: drag (useCardDrag's result), renderCard(id, style) -> the card, given a style that
 * sizes it like the card that was picked up.
 */
export function DragGhost({ drag, renderCard }) {
    const accent = useGameAccent();
    if (!drag.dragging || typeof document === 'undefined') {
        return null;
    }

    const cardStyle = { '--w': `${drag.dragging.width}px` };
    return createPortal(
        <div className="pk-drag-layer" style={accent ?? undefined} aria-hidden="true">
            <motion.div className="pk-drag-ghost" style={{ x: drag.x, y: drag.y }}>
                {renderCard(drag.dragging.id, cardStyle)}
            </motion.div>
        </div>,
        document.body,
    );
}
