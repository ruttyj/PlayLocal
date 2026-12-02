// A card that turns face up as it appears: the shared back first, then a half turn to the face.
// For a flight's renderCard when a card comes off a face-down pile into the open (a draw that
// lands face up); under reduced motion it is simply the face.
import { Card } from './Card.jsx';
import { useIsMotionReduced } from '../motion/presets.js';

/** props: face (null draws the back only), size, backTone? */
export function TurningCard({ face, size = 'sm', backTone }) {
    const reduced = useIsMotionReduced();
    if (!face || reduced) {
        return <Card face={face} size={size} backTone={backTone} />;
    }

    return (
        <div className="pk-turning">
            <Card face={face} size={size} />
            <div className="pk-turning__back">
                <Card face={null} size={size} backTone={backTone} />
            </div>
        </div>
    );
}
