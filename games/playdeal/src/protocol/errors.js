import { CoreErrors } from '@play/core';

// Error codes a refused command can carry (B1): the core codes plus PlayDeal's own.
// Shared with the client, which switches on the code.
// Each value equals its key so codes read the same in logs, tests and on the wire.
// Only things a player can do wrong get a code; programming errors throw instead.
const Errors = {
    ...CoreErrors,
    UNDERPAID: 'UNDERPAID',
    OVERPAID: 'OVERPAID',
    COLLECTION_NOT_YOURS: 'COLLECTION_NOT_YOURS',
    CARD_DOESNT_FIT: 'CARD_DOESNT_FIT',
};

export { Errors };
