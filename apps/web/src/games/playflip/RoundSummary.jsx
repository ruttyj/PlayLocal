// Between rounds (E1 notes): each player's final line, what it scored and the race to the target
// as bars. A sheet on the live table; drawn inline as the final table once the match is over.
import { motion } from 'framer-motion';
import { Avatar, Card, CardRow, Sheet, transitions } from '@play/ui-kit';
import { faceForKey } from './faces.jsx';
import { orderLine, repeatedNumberIds } from './model.js';

const SUMMARY_STATUS = {
    busted: { label: 'Bust', tone: 'bad' },
    stayed: { label: 'Banked', tone: 'ok' },
    lockedIn: { label: 'Locked in', tone: 'lock' },
    luckySeven: { label: 'Lucky 7', tone: 'lucky' },
    active: { label: 'Still in', tone: 'idle' },
};

function SummaryRow({ row, player, isMe, isLeader, isWinner, targetScore, definitions, reduced, index }) {
    const status = SUMMARY_STATUS[row.status] ?? null;
    const before = Math.min(1, row.previousTotal / targetScore);
    const after = Math.min(1, row.total / targetScore);
    const delay = reduced ? 0 : 0.25 + index * 0.08;
    let repeats = new Set();
    if (row.status === 'busted') {
        repeats = repeatedNumberIds(row.cards, definitions);
    }

    return (
        <li className={`relative rounded-md border bg-ink-2 px-3 pb-3.5 pt-2.5 ${isWinner || isLeader ? 'border-acc/50' : 'border-hair'}`}>
            <div className="flex items-center gap-2.5">
                <Avatar name={player?.name ?? '?'} color={player?.color} size="sm" />
                <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                        <b className="truncate text-[14px]">{isMe ? 'You' : player?.name}</b>
                        {isWinner && <span className="pf-chip" data-tone="lucky">Winner</span>}
                        {!isWinner && isLeader && <span className="pf-chip" data-tone="turn">Leader</span>}
                        {status && (
                            <span className="pf-chip" data-tone={status.tone}>
                                {status.label}
                            </span>
                        )}
                    </div>
                    <div className="mt-1.5 min-h-[42px]">
                        <CardRow size="xs" gap={4} emptyText="No cards">
                            {orderLine(row.cards, definitions).map((card) => (
                                <Card
                                    key={card.id}
                                    face={faceForKey(card.key, definitions)}
                                    size="xs"
                                    className={repeats.has(card.id) ? 'pf-card--repeat' : ''}
                                />
                            ))}
                        </CardRow>
                    </div>
                </div>
                <div className="text-right">
                    <div className={`pf-score text-[22px] ${row.score > 0 ? 'text-ok' : 'text-tx-2'}`}>+{row.score}</div>
                    <div className="pf-score mt-1 text-[28px]">{row.total}</div>
                </div>
            </div>
            <span className="pf-race" aria-hidden="true">
                <motion.i
                    className="pf-race__total"
                    initial={{ width: `${before * 100}%` }}
                    animate={{ width: `${after * 100}%` }}
                    transition={{ ...transitions.cinematic, delay }}
                />
            </span>
        </li>
    );
}

/**
 * The scoreboard itself.
 * props: summary (model.roundSummaryFrom), players (the room's, by seat), me, definitions, reduced
 */
export function RoundBoard({ summary, players, me, definitions, reduced }) {
    const leaderTotal = summary.rows[0]?.total ?? 0;
    return (
        <ol className="flex flex-col gap-1.5" aria-label={`Scores after round ${summary.round}`}>
            {summary.rows.map((row, index) => (
                <SummaryRow
                    key={row.playerId}
                    row={row}
                    index={index}
                    player={players.find((candidate) => candidate.seat === row.playerId)}
                    isMe={row.playerId === me}
                    isLeader={!summary.isMatchOver && row.total === leaderTotal && leaderTotal > 0}
                    isWinner={summary.winners.includes(row.playerId)}
                    targetScore={summary.targetScore}
                    definitions={definitions}
                    reduced={reduced}
                />
            ))}
        </ol>
    );
}

/** props: summary (or null when closed), onClose(), and RoundBoard's props */
export function RoundSummarySheet({ summary, onClose, players, me, definitions, reduced }) {
    return (
        <Sheet
            open={summary !== null}
            onOpenChange={(open) => {
                if (!open) {
                    onClose();
                }
            }}
            title={summary ? `Round ${summary.round}` : 'Round'}
            description={summary ? `First to ${summary.targetScore} wins` : undefined}
            footer={
                <button type="button" className="btn-primary w-full" onClick={onClose}>
                    Next round
                </button>
            }
        >
            {summary && <RoundBoard summary={summary} players={players} me={me} definitions={definitions} reduced={reduced} />}
        </Sheet>
    );
}
