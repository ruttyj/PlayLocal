import { defineZones } from '@play/core';

// PlayDeal's zones and who may see into them (E2). Views and event redaction are built from
// this, so the deck and other players' hands stay hidden everywhere at once.
//   deck            the face-down draw pile
//   active          cards played this turn (actions, "No"s); public
//   discard         public
//   hand:<id>       only its owner sees the cards; everyone sees the count
//   bank:<id>       public
//   collection:<id> one property set on the table, made and removed as sets form and break
//   pending:<id>    cards paid on a request, waiting for its author to place them
const zoneLayout = defineZones({
    deck: { visibility: 'hidden' },
    active: { visibility: 'public' },
    discard: { visibility: 'public' },
    hand: { visibility: 'owner', perPlayer: true },
    bank: { visibility: 'public', perPlayer: true },
    collection: { visibility: 'public', dynamic: true },
    pending: { visibility: 'public', dynamic: true },
});

export { zoneLayout };
