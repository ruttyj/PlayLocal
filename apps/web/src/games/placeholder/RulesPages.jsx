// The rules as a few short pages in a sheet (B2 "Rules"), with Back and Next. Each game passes
// its pages: [{ heading, body, cards? }], where cards are ui-kit faces drawn under the text.
import { useState } from 'react';
import { Card, Sheet } from '@play/ui-kit';

export function RulesPages({ open, onOpenChange, title, pages }) {
    const [pageIndex, setPageIndex] = useState(0);
    const page = pages[pageIndex];
    const isFirst = pageIndex === 0;
    const isLast = pageIndex === pages.length - 1;

    function handleOpenChange(nextOpen) {
        if (!nextOpen) {
            setPageIndex(0);
        }
        onOpenChange(nextOpen);
    }

    function goNext() {
        if (isLast) {
            handleOpenChange(false);
            return;
        }
        setPageIndex(pageIndex + 1);
    }

    return (
        <Sheet
            open={open}
            onOpenChange={handleOpenChange}
            title={title}
            description={`${pageIndex + 1} of ${pages.length}`}
            footer={
                <div className="flex gap-2.5">
                    <button type="button" className="btn-ghost flex-1" disabled={isFirst} onClick={() => setPageIndex(pageIndex - 1)}>
                        Back
                    </button>
                    <button type="button" className="btn-primary flex-1" onClick={goNext}>
                        {isLast ? 'Got it' : 'Next'}
                    </button>
                </div>
            }
        >
            <div className="glass p-3.5">
                <div className="tiny text-acc">{page.heading}</div>
                <p className="mt-1 text-[15px] text-tx-1">{page.body}</p>
                {page.cards && (
                    <div className="mt-3 flex flex-wrap justify-center gap-3">
                        {page.cards.map((face, index) => (
                            <Card key={index} face={face} size="sm" />
                        ))}
                    </div>
                )}
            </div>
        </Sheet>
    );
}
