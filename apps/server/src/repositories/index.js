import { MatchCommandRepository } from './MatchCommandRepository.js';
import { MatchRepository } from './MatchRepository.js';
import { MatchSnapshotRepository } from './MatchSnapshotRepository.js';
import { PlayerRepository } from './PlayerRepository.js';
import { PresetRepository } from './PresetRepository.js';
import { RoomMemberRepository } from './RoomMemberRepository.js';
import { RoomRepository } from './RoomRepository.js';
import { StatsRepository } from './StatsRepository.js';

/** One repository per table, all on `database`. */
export function createRepositories(database) {
    return {
        players: new PlayerRepository(database),
        rooms: new RoomRepository(database),
        members: new RoomMemberRepository(database),
        matches: new MatchRepository(database),
        matchCommands: new MatchCommandRepository(database),
        matchSnapshots: new MatchSnapshotRepository(database),
        stats: new StatsRepository(database),
        presets: new PresetRepository(database),
    };
}
