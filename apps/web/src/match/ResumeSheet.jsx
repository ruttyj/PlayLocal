// "Continue on another device": a QR code that opens this room on, say, a phone, as the same player
// in the same seat (identity/resumeCode.js). Mount it only while open: showing it makes a new code.
import { Sheet } from '@play/ui-kit';
import { errorMessage } from '@/api/http.js';
import { useResumeCode, useServerConfig } from '@/api/queries.js';
import { QrCode } from '@/components/QrCode.jsx';
import { resumeUrl } from '@/identity/resumeCode.js';
import { inviteUrl } from '@/lobby/lobbyLogic.js';

// As large as fits, since this link is twice as long as an invite's, which makes the code finer.
// The 175px is the sheet around it: a phone held sideways has little height to spare.
const QR_SIZE = 'min(320px, 80vw, 100dvh - 175px)';

function ResumeQrCode({ roomCode }) {
    const config = useServerConfig();
    const resumeCode = useResumeCode();

    if (resumeCode.error) {
        return (
            <div className="flex flex-col items-center gap-3">
                <p role="alert" className="text-sm text-bad">
                    {errorMessage(resumeCode.error)}
                </p>
                <button type="button" className="btn-ghost" onClick={() => resumeCode.refetch()}>
                    Try again
                </button>
            </div>
        );
    }
    if (config.isPending || resumeCode.isPending) {
        return <div className="skeleton" style={{ width: QR_SIZE, height: QR_SIZE }} aria-busy="true" aria-label="Making the QR code" />;
    }

    const roomUrl = inviteUrl(roomCode, { publicUrl: config.data.publicUrl, origin: window.location.origin });
    return <QrCode value={resumeUrl(roomUrl, resumeCode.data)} size={QR_SIZE} label="QR code to continue on another device" />;
}

export function ResumeSheet({ roomCode, onOpenChange }) {
    return (
        <Sheet
            open
            onOpenChange={onOpenChange}
            title="Continue on another device"
            description="Whoever scans this plays as you, so only scan it with your own device."
        >
            <div className="flex justify-center py-2">
                <ResumeQrCode roomCode={roomCode} />
            </div>
        </Sheet>
    );
}
