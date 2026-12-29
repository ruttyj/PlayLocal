// The public API of @play/ui-kit. See ../README.md for what each piece is for. Import the styles
// once in the app: `import '@play/ui-kit/styles.css'`.

// Tokens
export {
    surface,
    gameAccent,
    status,
    text,
    paper,
    hairline,
    avatarColors,
    fonts,
    typeScale,
    spacing,
    radii,
    elevation,
    cardWidths,
    accentFor,
    accentVariables,
    colorVariables,
    hexToRgbChannels,
} from './tokens.js';

// Components
export { Card, CARD_SIZES, describeFace } from './components/Card.jsx';
export { Pile } from './components/Pile.jsx';
export { Hand, fanLayout } from './components/Hand.jsx';
export { Zone } from './components/Zone.jsx';
export { Avatar, Seat, initialsOf, seatColor } from './components/Seat.jsx';
export { TurnTimerRing, remainingFraction } from './components/TurnTimerRing.jsx';
export { Sheet } from './components/Sheet.jsx';
export { GameTheme, useGameAccent } from './components/GameTheme.jsx';
export { TurningCard } from './components/TurningCard.jsx';
export { CardRow } from './components/CardRow.jsx';
export { AnimatedNumber } from './components/AnimatedNumber.jsx';
export { MomentBanner, FullScreenMoment } from './components/Moments.jsx';
export { useMediaQuery } from './hooks/useMediaQuery.js';
export { useWakeLock } from './hooks/useWakeLock.js';

// Interaction
export { DragGhost, dropTargetAt, dropTargetProps, useCardDrag } from './interaction/cardDrag.jsx';

// Motion
export { MOTION_PRESETS, transitions, variants, useIsMotionReduced, useMotionPreset } from './motion/presets.js';
export { planFlights, ownerOf, cardAnchorId } from './motion/planFlights.js';
export { ZoneTransitionProvider, useCardAnchor, useZoneAnchor, useZoneTransitions } from './motion/ZoneTransitions.jsx';
export { LAND_MS, usePlaybackQueue } from './motion/usePlaybackQueue.js';

// Feedback
export { SHELL_CUES, cueFor, playCue, playCuesFor, playFeedbackSound, playSound, preloadSounds, registerSounds, vibrate } from './feedback/cues.js';
export {
    DEFAULT_FEEDBACK_SETTINGS,
    getFeedbackSettings,
    updateFeedbackSettings,
    useFeedbackSettings,
} from './feedback/settings.js';
