// The lobby's "Scan to join" card: the room's QR code always in view while seats are open, so
// a friend at the same table can scan the host's screen without anyone opening a menu. The
// code beside it is for typing in on the home screen; "Share link" opens the invite sheet.
import { QrCode } from '@/components/QrCode.jsx';
import { formatRoomCode } from './lobbyLogic.js';

export function InviteCard({ url, code, onShare }) {
    return (
        <section className="glass flex items-center gap-4 p-3.5" aria-label="Invite friends">
            <QrCode value={url} size={132} />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="tiny">Scan to join</div>
                <div className="display select-all text-[28px] leading-none tracking-[0.06em] text-tx-0">{formatRoomCode(code)}</div>
                <p className="text-xs text-tx-2">Point a phone camera here, or enter the code on the home screen.</p>
                <button type="button" className="pill-acc mt-1.5 self-start" onClick={onShare}>
                    Share link
                </button>
            </div>
        </section>
    );
}
