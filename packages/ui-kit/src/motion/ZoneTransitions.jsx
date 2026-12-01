// Card flights between zones (F1), driven by core `cardMoved` events.
//
//   <ZoneTransitionProvider>            once around a table; draws the flight layer
//   useZoneAnchor(zoneId)               a ref for any element a card can fly to or from
//                                       (Pile, Zone and Seat take a `zoneId` prop and call it)
//   useZoneTransitions(events, opts)    plays the flights for each new batch of events
//
// This is the basic version: flights are drawn over the table while the view has already moved
// the card, so a table that wants the card to "arrive" hides it while `inFlight` has its id.
// The view-after-landing queue described in F1 is a later refinement.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { Card } from '../components/Card.jsx';
import { MOTION_PRESETS, transitions, useIsMotionReduced } from './presets.js';
import { planFlights } from './planFlights.js';
import { cardWidths } from '../tokens.js';

const ZoneTransitionContext = createContext(null);

// The width a flying card is drawn at, between the sizes most hands and piles use.
const FLIGHT_CARD_SIZE = 'sm';

// --- Anchors --------------------------------------------------------------

/** { zoneId: rect } for every registered anchor that is on the page now. */
function measureAnchors(elements) {
    const anchors = {};
    for (const [zoneId, element] of elements) {
        if (!element.isConnected) {
            continue;
        }
        const rect = element.getBoundingClientRect();
        anchors[zoneId] = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
    }
    return anchors;
}

/**
 * A ref callback that registers its element as the anchor for `zoneId` ('hand:2', 'build:1',
 * 'seat:<playerId>'). Returns undefined outside a provider or without an id, so it can be passed
 * straight to `ref` either way.
 */
export function useZoneAnchor(zoneId) {
    const context = useContext(ZoneTransitionContext);
    const registerAnchor = context?.registerAnchor;
    return useCallback(
        (element) => {
            if (!registerAnchor || zoneId === undefined || zoneId === null) {
                return;
            }
            registerAnchor(zoneId, element);
        },
        [registerAnchor, zoneId],
    );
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

function Flight({ flight, renderCard, reduced, onDone }) {
    const width = cardWidths[FLIGHT_CARD_SIZE];
    const from = centreOf(flight.from, width);
    const to = centreOf(flight.to, width);
    const delay = flight.delay / 1000;

    let animation;
    if (reduced) {
        // Reduced motion: no travel, a short fade at the destination.
        animation = {
            initial: { x: to.x, y: to.y, opacity: 0 },
            animate: { x: to.x, y: to.y, opacity: [0, 1, 0] },
            transition: { duration: 0.3, delay },
        };
    } else {
        animation = {
            initial: { x: from.x, y: from.y, scale: 1, rotate: 0, opacity: 1 },
            animate: { x: to.x, y: to.y, scale: [1, 1.12, 1], rotate: [0, -8, 0], opacity: 1 },
            transition: { ...transitions.physical, delay, scale: { duration: flight.duration / 1000, delay } },
        };
    }

    return (
        <motion.div className="pk-flight" {...animation} onAnimationComplete={() => onDone(flight.key)}>
            {renderCard(flight, FLIGHT_CARD_SIZE)}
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
                <Flight key={flight.key} flight={flight} renderCard={flight.renderCard} reduced={reduced} onDone={onDone} />
            ))}
        </div>,
        document.body,
    );
}

// --- Provider -------------------------------------------------------------

export function ZoneTransitionProvider({ children }) {
    const elementsRef = useRef(new Map());
    const [flights, setFlights] = useState([]);
    const reduced = useIsMotionReduced();

    const registerAnchor = useCallback((zoneId, element) => {
        if (element) {
            elementsRef.current.set(zoneId, element);
        } else {
            elementsRef.current.delete(zoneId);
        }
    }, []);

    const launch = useCallback((newFlights) => {
        setFlights((existing) => [...existing, ...newFlights]);
    }, []);

    const land = useCallback((key) => {
        setFlights((existing) => existing.filter((flight) => flight.key !== key));
    }, []);

    const measure = useCallback(() => measureAnchors(elementsRef.current), []);

    const value = useMemo(
        () => ({ registerAnchor, launch, measure, reduced, flights }),
        [registerAnchor, launch, measure, reduced, flights],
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
 * Plays the flights for `events` (a MatchUpdate's events) each time a new array arrives.
 * options:
 *   perPlayerKinds  zone kinds owned by a player (['hand', 'bank']), so a move into a hidden
 *                   zone flies to that player's seat anchor
 *   isBigMoment?    (events) => boolean: use the cinematic timing for this batch
 *   renderCard?     (flight, size) => element; defaults to a face-down card. flight.cardId is
 *                   null for moves this viewer may not see.
 * Returns { inFlight }: a Set of the card ids flying now.
 */
export function useZoneTransitions(events, { perPlayerKinds = [], isBigMoment, renderCard = defaultRenderCard } = {}) {
    const context = useContext(ZoneTransitionContext);
    const kindsKey = perPlayerKinds.join(',');
    const optionsRef = useRef({ isBigMoment, renderCard });
    optionsRef.current = { isBigMoment, renderCard };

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
