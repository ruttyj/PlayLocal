import React from 'react';

/**
 * The steps hosting goes through before friends can join, in order. A step is done once the
 * session has moved past its status.
 */
const STEPS = [
    { status: 'starting-server', label: 'Starting the game server' },
    { status: 'starting-tunnel', label: 'Opening the share link' },
];

/**
 * @param {number} stepIndex
 * @param {number} currentIndex
 * @returns {'done' | 'active' | 'pending'}
 */
function stepState(stepIndex, currentIndex) {
    if (stepIndex < currentIndex) {
        return 'done';
    }
    if (stepIndex === currentIndex) {
        return 'active';
    }
    return 'pending';
}

/**
 * Stands in for the share link and the host's seat while hosting starts, so it is clear the
 * launcher is working and what it is waiting on.
 * @param {{ status: import('./hostingStatus.js').HostingStatus }} props
 */
export default function StartingPanel({ status }) {
    const currentIndex = STEPS.findIndex((step) => step.status === status);

    return (
        <section className="panel starting" aria-labelledby="starting-heading" aria-busy="true">
            <div className="starting-heading">
                <span className="spinner" aria-hidden="true" />
                <h2 id="starting-heading">Getting ready…</h2>
            </div>
            <ol className="steps">
                {STEPS.map((step, index) => {
                    const state = stepState(index, currentIndex);
                    return (
                        <li key={step.status} className={`step step-${state}`}>
                            <span className="step-mark" aria-hidden="true">{state === 'done' ? '✓' : ''}</span>
                            {step.label}
                            {state === 'done' && <span className="visually-hidden"> (done)</span>}
                        </li>
                    );
                })}
            </ol>
            <p className="muted">The share link and your seat appear here once friends can join. This usually takes about 15 seconds.</p>
        </section>
    );
}
