// PlayFlip's plugin. The Table is the shared placeholder until Phase 3E builds the real one.
import { PlaceholderTable } from '../placeholder/PlaceholderTable.jsx';
import { RulesPages } from '../placeholder/RulesPages.jsx';
import { ThumbnailScene } from '../placeholder/ThumbnailScene.jsx';

const CORAL = '#e23d6d';

function numberFace(number) {
    return { tone: CORAL, big: String(number), corner: String(number) };
}

const DOUBLE = { tone: '#b8860b', big: '×2', label: 'Modifier' };

const RULE_PAGES = [
    { heading: 'Goal', body: 'Be the first to reach the target score over several rounds.' },
    {
        heading: 'Hit or stay',
        body: 'On your turn take another card or stay. A number you already have busts you for the round.',
        cards: [numberFace(4), numberFace(9), numberFace(4)],
    },
    { heading: 'Seven of a kind', body: 'Seven different numbers ends the round at once and earns a bonus.' },
    { heading: 'Specials', body: 'Modifiers add to or double your round. Action cards freeze a player or make them draw.', cards: [DOUBLE] },
];

export const id = 'playflip';
export const Table = PlaceholderTable;

export function RulesSheet({ open, onOpenChange }) {
    return <RulesPages open={open} onOpenChange={onOpenChange} title="PlayFlip rules" pages={RULE_PAGES} />;
}

export function Thumbnail({ size = 'md' }) {
    return <ThumbnailScene cards={[numberFace(4), numberFace(9), DOUBLE]} size={size} />;
}
