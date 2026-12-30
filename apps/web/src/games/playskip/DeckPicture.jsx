// The two pictures of a deck: a fan of the cards that give it its character, and a small chart of
// how many of each card it has.
import { Card } from '@play/ui-kit';
import { optionalCardKeys } from '@play/game-playskip/special-cards';
import { ORDINARY_KEYS, dealtCards, describeCards, showcaseCards } from './decks.js';
import { faceOf, shortLabel, tileLabel } from './faces.js';

// Where each card of the fan stands, in steps from the middle: the first is the one in front.
const FAN_PLACES = [0, -1, 1];
// More special cards than this and the last column of the chart is all the others together.
const MAX_SPECIAL_COLUMNS = 6;

/** A fan of up to three real cards, on the glow the game's own picture has. Decoration only. */
export function DeckFan({ options }) {
    const keys = showcaseCards(options, FAN_PLACES.length);
    return (
        <div className="dk-fan" aria-hidden="true">
            {keys.map((key, index) => (
                <Card key={key} face={faceOf({ key })} size="sm" style={{ '--at': FAN_PLACES[index] }} />
            ))}
        </div>
    );
}

function chartColumns(options) {
    const cards = dealtCards(options);
    const columns = ORDINARY_KEYS.map((key) => {
        return { label: shortLabel({ key }), drawn: tileLabel({ key }), count: cards[key] ?? 0, kind: key === 'PLUS_1' ? 'special' : 'number' };
    });

    const special = optionalCardKeys(cards);
    const hasTooMany = special.length > MAX_SPECIAL_COLUMNS;
    const shown = hasTooMany ? special.slice(0, MAX_SPECIAL_COLUMNS - 1) : special;
    for (const key of shown) {
        columns.push({ label: shortLabel({ key }), drawn: tileLabel({ key }), count: cards[key], kind: 'special' });
    }
    if (hasTooMany) {
        let count = 0;
        for (const key of special.slice(shown.length)) {
            count += cards[key];
        }
        columns.push({ label: '…', drawn: '…', count, kind: 'special' });
    }
    return columns;
}

/** A column per card, as tall as its share of the deck's most common card. */
export function DeckChart({ options }) {
    const columns = chartColumns(options);
    const most = Math.max(1, ...columns.map((column) => column.count));
    return (
        <div className="dk-chart" role="img" aria-label={describeCards(options)} style={{ '--columns': columns.length }}>
            {columns.map(({ label, drawn, count, kind }) => (
                <span key={label} className="dk-chart__column" data-kind={kind} data-empty={count === 0 ? '' : undefined} title={`${label}: ${count}`}>
                    <span className="dk-chart__space">
                        <i style={{ height: `${(count / most) * 100}%` }} />
                    </span>
                    <span className="dk-chart__label">{drawn}</span>
                </span>
            ))}
        </div>
    );
}
