// A yes/no question in a sheet (kick a player, leave the room, end the match).
import { Sheet } from '@play/ui-kit';

export function ConfirmSheet({
    open,
    onOpenChange,
    title,
    description,
    confirmLabel,
    cancelLabel = 'Cancel',
    onConfirm,
    isDanger = false,
    isBusy = false,
}) {
    return (
        <Sheet
            open={open}
            onOpenChange={onOpenChange}
            title={title}
            description={description}
            footer={
                <div className="flex gap-2.5">
                    <button type="button" className="btn-ghost flex-1 px-3" onClick={() => onOpenChange(false)}>
                        {cancelLabel}
                    </button>
                    <button
                        type="button"
                        className={isDanger ? 'btn-primary flex-1 text-[#1a0306] [--acc:var(--bad)]' : 'btn-primary flex-1'}
                        disabled={isBusy}
                        onClick={onConfirm}
                    >
                        {confirmLabel}
                    </button>
                </div>
            }
        />
    );
}
