// A game's thumbnail: a few real ui-kit cards fanned on the game's accent glow (B2 "drawn from
// real ui-kit cards"). `cards` are faces; `size` the card size; the scene fills its parent.
import { Card } from '@play/ui-kit';

const TILTS = [-14, 2, 15, -6, 9];

export function ThumbnailScene({ cards, size = 'md' }) {
    const middle = (cards.length - 1) / 2;
    return (
        <div
            className="relative flex h-full w-full items-center justify-center overflow-hidden"
            style={{ background: 'radial-gradient(120% 120% at 20% 0%, color-mix(in srgb, var(--acc) 55%, #0c1222), #0c1222 72%)' }}
            aria-hidden="true"
        >
            {cards.map((face, index) => {
                const offset = index - middle;
                return (
                    <div
                        key={index}
                        style={{
                            transform: `translateY(${Math.abs(offset) * 6}px) rotate(${TILTS[index % TILTS.length]}deg)`,
                            marginLeft: index === 0 ? 0 : '-12%',
                        }}
                    >
                        <Card face={face} size={size} />
                    </div>
                );
            })}
        </div>
    );
}
