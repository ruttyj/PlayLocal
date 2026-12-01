// "Invite friends" (B2): a QR code for people in the same room, the phone's share sheet and Copy
// for everyone else. The link uses the server's public URL (the tunnel) when it has one.
import { toast } from 'sonner';
import { Sheet } from '@play/ui-kit';
import { QrCode } from '@/components/QrCode.jsx';

async function copyText(text) {
    try {
        await navigator.clipboard.writeText(text);
        toast.success('Link copied');
    } catch {
        toast.error('Couldn\'t copy. Press and hold the link to copy it.');
    }
}

async function shareLink(url, title) {
    try {
        await navigator.share({ title, text: `Join me in ${title}`, url });
    } catch (error) {
        // Closing the share sheet rejects with AbortError: not a failure worth a message.
        if (error?.name !== 'AbortError') {
            await copyText(url);
        }
    }
}

export function InviteSheet({ open, onOpenChange, url, title }) {
    const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
    return (
        <Sheet
            open={open}
            onOpenChange={onOpenChange}
            title="Invite friends"
            description="Anyone with this link can join while seats are open."
        >
            <div className="flex justify-center pt-2">
                <QrCode value={url} />
            </div>
            <div className="glass mt-[18px] select-all break-all px-3.5 py-3 font-mono text-[13px] text-tx-1">{url}</div>
            <div className="mt-3 flex gap-2.5 pb-1">
                {canShare && (
                    <button type="button" className="btn-primary flex-1" onClick={() => shareLink(url, title)}>
                        Share link
                    </button>
                )}
                <button type="button" className={canShare ? 'btn-ghost w-[110px]' : 'btn-primary flex-1'} onClick={() => copyText(url)}>
                    Copy
                </button>
            </div>
        </Sheet>
    );
}
