// PlayCount's plugin. The Table is the shared placeholder until Phase 3D builds the real one.
import { PlaceholderTable } from '../placeholder/PlaceholderTable.jsx';
import { RulesPages } from '../placeholder/RulesPages.jsx';
import { ThumbnailScene } from '../placeholder/ThumbnailScene.jsx';

const TEAL = '#159c90';

/** A number card: one teal with a 1→12 tick bar (no colour bands by value, A3). */
function numberFace(number) {
    return { tone: TEAL, big: String(number), corner: String(number), progress: { at: number, of: 12 } };
}

const WILD = { tone: '#6f58ff', big: '★', label: 'Wild' };

const RULE_PAGES = [
    { heading: 'Goal', body: 'Be the first to play every card from your stock pile.' },
    {
        heading: 'Building',
        body: 'Four shared piles count up from 1 to 12. Play the next number on any pile; a full pile is cleared.',
        cards: [numberFace(1), numberFace(2), numberFace(3)],
    },
    { heading: 'Your turn', body: 'Draw up to 5. Play from your hand, the top of your stock or your discard piles. Discard one to end.' },
    { heading: 'Wilds', body: 'A wild counts as whatever number the pile needs.', cards: [WILD] },
];

export const id = 'playcount';
export const Table = PlaceholderTable;

export function RulesSheet({ open, onOpenChange }) {
    return <RulesPages open={open} onOpenChange={onOpenChange} title="PlayCount rules" pages={RULE_PAGES} />;
}

export function Thumbnail({ size = 'md' }) {
    return <ThumbnailScene cards={[numberFace(1), numberFace(2), numberFace(3)]} size={size} />;
}
