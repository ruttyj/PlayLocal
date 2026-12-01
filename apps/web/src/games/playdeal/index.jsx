// PlayDeal's plugin. The Table is the shared placeholder until Phase 3C builds the real one.
import { PlaceholderTable } from '../placeholder/PlaceholderTable.jsx';
import { RulesPages } from '../placeholder/RulesPages.jsx';
import { ThumbnailScene } from '../placeholder/ThumbnailScene.jsx';

const OLD_TOWN = { tone: '#c8372d', band: 'Old Town', value: 3, title: 'Lantern Row', ladder: [[1, 2], [2, 3], [3, 6]] };
const SUMMIT = { tone: '#2f6fe0', band: 'Summit', value: 4, title: 'Cliffside Villa' };
const GREENBELT = { tone: '#2fa86b', band: 'Greenbelt', value: 4, title: 'Mossgate Manor' };
const MONEY = { tone: '#b8860b', big: '3', corner: '3', label: 'Money' };
const DEBT_CALL = { tone: '#3a3f5c', band: 'Action', value: 3, title: 'Debt Call', label: 'A player pays 5' };

const RULE_PAGES = [
    { heading: 'Goal', body: 'Be the first to own three complete districts of Port Merrow.' },
    {
        heading: 'Your turn',
        body: 'Draw 2. Play up to 3 cards: bank money, lay down properties, or play actions. Keep 7 or fewer.',
        cards: [MONEY, OLD_TOWN, DEBT_CALL],
    },
    { heading: 'Rent and actions', body: 'Charge rent on the districts you hold, call in debts, and swap or take properties.' },
    { heading: 'Paying', body: 'You pay from your bank and properties. No change is given.' },
];

export const id = 'playdeal';
export const Table = PlaceholderTable;

export function RulesSheet({ open, onOpenChange }) {
    return <RulesPages open={open} onOpenChange={onOpenChange} title="PlayDeal rules" pages={RULE_PAGES} />;
}

export function Thumbnail({ size = 'md' }) {
    return <ThumbnailScene cards={[OLD_TOWN, SUMMIT, GREENBELT]} size={size} />;
}
