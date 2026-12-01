// PlayDeal's plugin: the table, the rules sheet and the lobby thumbnail.
import { RulesPages } from '../placeholder/RulesPages.jsx';
import { ThumbnailScene } from '../placeholder/ThumbnailScene.jsx';
import { PlayDealTable } from './PlayDealTable.jsx';

const OLD_TOWN = { tone: '#a50c0c', band: 'Old Town', value: 3, title: 'Lantern Row', ladder: [[1, 2], [2, 3], [3, 6]] };
const SUMMIT = { tone: '#134bbf', band: 'Summit Heights', value: 4, title: 'Cliffside Villa' };
const GREENBELT = { tone: '#049004', band: 'Greenbelt', value: 4, title: 'Mossgate Manor' };
const MONEY = { tone: '#a8790f', big: '3', corner: '3', label: 'Money' };
const DEBT_CALL = { tone: '#3a3f5c', band: 'Action', value: 3, title: 'Debt Call', label: 'One player pays 5' };
const NOPE = { tone: '#b3263a', band: 'Action', value: 4, title: 'Nope', big: '✕', label: 'Cancel an action' };

const RULE_PAGES = [
    { heading: 'Goal', body: 'Be the first to own three complete districts of Port Merrow.' },
    {
        heading: 'Your turn',
        body: 'Draw 2 (5 if your hand is empty). Then make up to 3 plays: bank money, lay down properties, or play actions. Keep 7 cards or fewer at the end.',
        cards: [MONEY, OLD_TOWN, DEBT_CALL],
    },
    {
        heading: 'Tap, then tap',
        body: 'Tap a card to select it; everywhere it can go lights up. Tap where it goes. Moves aimed at other players ask you to confirm.',
    },
    { heading: 'Rent and actions', body: 'Charge rent on your districts, call in debts, steal or swap properties, or take a full set with a Hostile Takeover.' },
    {
        heading: 'Nope',
        body: 'A Nope cancels an action aimed at you. The other player can Nope your Nope, and so on.',
        cards: [NOPE],
    },
    { heading: 'Paying', body: 'Pay from your bank and your districts, never your hand. No change is given, and cards you hand over must all be needed.' },
];

export const id = 'playdeal';
export const Table = PlayDealTable;

export function RulesSheet({ open, onOpenChange }) {
    return <RulesPages open={open} onOpenChange={onOpenChange} title="PlayDeal rules" pages={RULE_PAGES} />;
}

export function Thumbnail({ size = 'md' }) {
    return <ThumbnailScene cards={[OLD_TOWN, SUMMIT, GREENBELT]} size={size} />;
}
