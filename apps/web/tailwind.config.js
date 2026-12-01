import playPreset from '@play/ui-kit/tailwind-preset';

/** @type {import('tailwindcss').Config} */
export default {
    presets: [playPreset],
    // The ui-kit draws with its own CSS; only the shell's sources use utilities.
    content: ['./index.html', './src/**/*.{js,jsx}'],
};
