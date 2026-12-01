// Loading placeholders in the shape of what's coming, so the screen doesn't jump when it lands.

export function LobbySkeleton() {
    return (
        <div className="screen" aria-busy="true" aria-label="Loading the room">
            <div className="flex h-11 items-center gap-2.5">
                <div className="skeleton h-[38px] w-[38px] rounded-full" />
                <div className="flex-1">
                    <div className="skeleton h-4 w-32" />
                    <div className="skeleton mt-1.5 h-3 w-24" />
                </div>
            </div>
            <div className="glass overflow-hidden">
                <div className="skeleton h-[150px] rounded-none" />
                <div className="p-3.5">
                    <div className="skeleton h-7 w-40" />
                    <div className="skeleton mt-2 h-3.5 w-full" />
                    <div className="skeleton mt-1.5 h-3.5 w-2/3" />
                </div>
            </div>
            <div className="skeleton h-3 w-16" />
            <div className="flex justify-between">
                {[0, 1, 2, 3, 4].map((index) => (
                    <div key={index} className="flex w-16 flex-col items-center gap-1.5">
                        <div className="skeleton h-10 w-10 rounded-full" />
                        <div className="skeleton h-3 w-10" />
                    </div>
                ))}
            </div>
        </div>
    );
}

export function TableSkeleton() {
    return (
        <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading the table">
            <div className="flex justify-around py-2">
                {[0, 1, 2].map((index) => (
                    <div key={index} className="skeleton h-8 w-8 rounded-full" />
                ))}
            </div>
            <div className="skeleton h-28" />
            <div className="skeleton h-64" />
        </div>
    );
}
