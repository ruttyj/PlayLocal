// Card flights between zones (F1), driven by core `cardMoved` events.
//
//   <ZoneTransitionProvider>            once around a table; draws the flight layer
//   useZoneAnchor(zoneId)               a ref for any element a card can fly to or from
//                                       (Pile, Zone and Seat take a `zoneId` prop and call it)
//   useCardAnchor(cardId)               a ref for one card's own slot: its flights land there
//   useZoneTransitions(events, opts)    plays the flights for each new batch of events
//
// Flights are drawn over the table while the view has already moved the card, so a table that
// wants the card to "arrive" hides it while `inFlight` has its id (or plays its events through
// usePlaybackQueue, which hides arriving cards until their step lands). A flight ends when its
// animation completes or, when the browser never runs it (a background tab), on a timer.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { Card } from '../components/Card.jsx';
import { MOTION_PRESETS, transitions, useIsMotionReduced } from './presets.js';
import { cardAnchorId, planFlights } from './planFlights.js';
import { cardWidths } from '../tokens.js';

const ZoneTransitionContext = createContext(null);

// The width a flying card is drawn at, between the sizes most hands and piles use.
const FLIGHT_CARD_SIZE = 'sm';

// How long past its planned end a flight may run before it is taken down anyway. Springs settle
// a little after `duration`; past this the animation isn't running at all.
const FLIGHT_GRACE_MS = 1200;

// --- Anchors --------------------------------------------------------------

/**
 * { zoneId: rect } for every anchor on the page now. When several elements register the same
 * zone (a collection drawn in a summary chip and in an open tableau), the newest one still on
 * the page wins.
 */
function measureAnchors(elementsByZone) {
    const anchors = {};
    for (const [zoneId, elements] of elementsByZone) {
        for (let index = elements.length - 1; index >= 0; index -= 1) {
            const element = elements[index];
            if (!element.isConnected) {
                continue;
            }
            const rect = element.getBoundingClientRect();
            anchors[zoneId] = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
            break;
        }
    }
    return anchors;
}

/**
 * A ref callback that registers its element as an anchor for `zoneId` ('hand:2', 'build:1',
 * 'seat:<playerId>'). Several elements may register one zone; each unregisters only itself.
 * Does nothing outside a provider or without an id, so it can be passed to `ref` either way.
 */
export function useZoneAnchor(zoneId) {
    const context = useContext(ZoneTransitionContext);
    const registerAnchor = context?.registerAnchor;
    const unregisterAnchor = context?.unregisterAnchor;
    const elementRef = useRef(null);

    return useCallback(
        (element) => {
            if (!registerAnchor || zoneId === undefined || zoneId === null) {
                return;
            }
            if (element) {
                elementRef.current = element;
                registerAnchor(zoneId, element);
                return;
            }
            if (elementRef.current) {
                unregisterAnchor(zoneId, elementRef.current);
                elementRef.current = null;
            }
        },
        [registerAnchor, unregisterAnchor, zoneId],
    );
}

/** A ref for the element drawing one card on the table: flights for that card land on it. */
export function useCardAnchor(cardId) {
    const hasCard = cardId !== null && cardId !== undefined;
    return useZoneAnchor(hasCard ? cardAnchorId(cardId) : undefined);
}

// --- Flight layer ---------------------------------------------------------

/** Where to place a card of `width` so its centre sits on the rect's centre. */
function centreOf(rect, width) {
    const height = width * 1.4;
    return {
        x: rect.left + rect.width / 2 - width / 2,
        y: rect.top + rect.height / 2 - height / 2,
    };
}

function flightAnimation(flight, reduced) {
    const width = flight.cardWidth ?? cardWidths[FLIGHT_CARD_SIZE];
    const from = centreOf(flight.from, width);
    const to = centreOf(flight.to, width);
    const delay = flight.delay / 1000;

    if (reduced) {
        // Reduced motion: no travel, a short fade at the destination.
        return {
            initial: { x: to.x, y: to.y, opacity: 0 },
            animate: { x: to.x, y: to.y, opacity: [0, 1, 0] },
            transition: { duration: 0.3, delay },
        };
    }
    return {
        initial: { x: from.x, y: from.y, scale: 1, rotate: 0, opacity: 1 },
        animate: { x: to.x, y: to.y, scale: [1, 1.12, 1], rotate: [0, -8, 0], opacity: 1 },
        transition: { ...transitions.physical, delay, scale: { duration: flight.duration / 1000, delay } },
    };
}

function Flight({ flight, reduced, onDone }) {
    // The safety net: a flight the browser never animates still ends, so its card shows.
    useEffect(() => {
        const timer = setTimeout(() => onDone(flight.key), flight.delay + flight.duration + FLIGHT_GRACE_MS);
        return () => clearTimeout(timer);
    }, [flight, onDone]);

    return (
        <motion.div className="pk-flight" {...flightAnimation(flight, reduced)} onAnimationComplete={() => onDone(flight.key)}>
            {flight.renderCard(flight, FLIGHT_CARD_SIZE)}
        </motion.div>
    );
}

function defaultRenderCard(flight, size) {
    return <Card face={null} size={size} />;
}

function FlightLayer({ flights, reduced, onDone }) {
    if (flights.length === 0 || typeof document === 'undefined') {
        return null;
    }
    return createPortal(
        <div className="pk-flight-layer" aria-hidden="true">
            {flights.map((flight) => (
                <Flight key={flight.key} flight={flight} reduced={reduced} onDone={onDone} />
            ))}
        </div>,
        document.body,
    );
}

// --- Provider -------------------------------------------------------------

function useAnchorRegistry() {
    const elementsRef = useRef(new Map());

    const registerAnchor = useCallback((zoneId, element) => {
        const elements = (elementsRef.current.get(zoneId) ?? []).filter((existing) => existing !== element);
        elements.push(element);
        elementsRef.current.set(zoneId, elements);
    }, []);

    const unregisterAnchor = useCallback((zoneId, element) => {
        const elements = (elementsRef.current.get(zoneId) ?? []).filter((existing) => existing !== element);
        if (elements.length === 0) {
            elementsRef.current.delete(zoneId);
        } else {
            elementsRef.current.set(zoneId, elements);
        }
    }, []);

    const measure = useCallback(() => measureAnchors(elementsRef.current), []);
    return { registerAnchor, unregisterAnchor, measure };
}

export function ZoneTransitionProvider({ children }) {
    const { registerAnchor, unregisterAnchor, measure } = useAnchorRegistry();
    const [flights, setFlights] = useState([]);
    const reduced = useIsMotionReduced();

    const launch = useCallback((newFlights) => {
        setFlights((existing) => [...existing, ...newFlights]);
    }, []);

    const land = useCallback((key) => {
        setFlights((existing) => existing.filter((flight) => flight.key !== key));
    }, []);

    const value = useMemo(
        () => ({ registerAnchor, unregisterAnchor, launch, measure, reduced, flights }),
        [registerAnchor, unregisterAnchor, launch, measure, reduced, flights],
    );

    return (
        <ZoneTransitionContext.Provider value={value}>
            {children}
            <FlightLayer flights={flights} reduced={reduced} onDone={land} />
        </ZoneTransitionContext.Provider>
    );
}

// --- The hook -------------------------------------------------------------

let batchCounter = 0;

/**
 * Plays the flights for `events` (a MatchUpdate's events, or a playback step's) each time a new
 * array arrives.
 * options:
 *   perPlayerKinds  zone kinds owned by a player (['hand', 'bank']), so a move into a hidden
 *                   zone flies to that player's seat anchor
 *   isBigMoment?    (events) => boolean: use the cinematic timing for this batch
 *   renderCard?     (flight, size) => element; defaults to a face-down card. flight.cardId is
 *                   null for moves this viewer may not see; flight.fromZoneId / toZoneId say
 *                   where it goes (a card off the deck can turn face up: TurningCard)
 *   cardWidth?      the px width renderCard draws its cards at, when not the size's own
 * Returns { inFlight }: a Set of the card ids flying now.
 */
export function useZoneTransitions(events, { perPlayerKinds = [], isBigMoment, renderCard = defaultRenderCard, cardWidth } = {}) {
    const context = useContext(ZoneTransitionContext);
    const kindsKey = perPlayerKinds.join(',');
    const optionsRef = useRef({ isBigMoment, renderCard, cardWidth });
    optionsRef.current = { isBigMoment, renderCard, cardWidth };

    useEffect(() => {
        if (!context || !events || events.length === 0) {
            return;
        }

        const { isBigMoment: isBig, renderCard: render } = optionsRef.current;
        let preset = MOTION_PRESETS.physical;
        if (context.reduced) {
            preset = MOTION_PRESETS.reduced;
        } else if (isBig?.(events)) {
            preset = MOTION_PRESETS.bigMoment;
        }

        const board = { anchors: context.measure(), perPlayerKinds: new Set(kindsKey.split(',')) };
        batchCounter += 1;
        const batch = batchCounter;
        const planned = planFlights(events, board, preset).map((flight) => ({
            ...flight,
            key: `${batch}:${flight.key}`,
            renderCard: render,
            cardWidth: optionsRef.current.cardWidth,
        }));
        if (planned.length > 0) {
            context.launch(planned);
        }
        // Only a new events array starts flights; the context changes as flights land.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [events, kindsKey]);

    const inFlight = useMemo(() => {
        const ids = new Set();
        for (const flight of context?.flights ?? []) {
            if (flight.cardId !== null) {
                ids.add(flight.cardId);
            }
        }
        return ids;
    }, [context?.flights]);

    return { inFlight };
}
