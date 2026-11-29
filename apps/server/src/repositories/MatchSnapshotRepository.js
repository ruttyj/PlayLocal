import { TableRepository } from './TableRepository.js';

// match_snapshots: a checkpoint of a match after command `seq`. `state` is the runtime's save()
// at that point (see MatchService: core's state holds class instances and an RNG, so a snapshot
// is the replayable save rather than the live state).

const SPEC = {
    table: 'match_snapshots',
    key: ['matchId', 'seq'],
    fields: [
        { field: 'matchId', column: 'match_id' },
        { field: 'seq', column: 'seq' },
        { field: 'state', column: 'state_json', type: 'json' },
    ],
};

export class MatchSnapshotRepository extends TableRepository {
    constructor(database) {
        super(database, SPEC);
    }

    /** The match's latest snapshot, or null. */
    findLatest(matchId) {
        const snapshots = this.select('match_id = ? ORDER BY seq DESC LIMIT 1', matchId);
        return snapshots[0] ?? null;
    }
}
