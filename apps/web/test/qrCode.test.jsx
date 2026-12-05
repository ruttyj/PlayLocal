import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import QRCode from 'qrcode';
import { QrCode } from '../src/components/QrCode.jsx';
import { qrShape } from '../src/components/qrShape.js';
import { formatRoomCode } from '../src/lobby/lobbyLogic.js';

const URL = 'https://example.trycloudflare.com/r/ABCD';

describe('qrShape', () => {
    it('keeps every dark module outside the eyes as a dot, and only those', () => {
        const { modules } = QRCode.create(URL, { errorCorrectionLevel: 'Q' });
        const { size, dots, finders } = qrShape(URL);

        expect(size).toBe(modules.size);
        expect(finders).toEqual([
            { row: 0, column: 0 },
            { row: 0, column: size - 7 },
            { row: size - 7, column: 0 },
        ]);
        for (const { row, column } of dots) {
            expect(modules.get(row, column)).toBe(1);
        }

        // Each eye is 33 dark modules: a 24-module ring around a 9-module centre.
        let darkCount = 0;
        for (const bit of modules.data) {
            darkCount += bit;
        }
        expect(dots.length).toBe(darkCount - 3 * 33);
    });
});

describe('QrCode', () => {
    it('draws an accessible card with three eyes', () => {
        const { container } = render(<QrCode value={URL} size={120} />);

        expect(screen.getByRole('img', { name: `QR code for ${URL}` })).toBeInTheDocument();
        expect(container.querySelectorAll('.qr-card__pupil')).toHaveLength(3);
        expect(container.querySelector('.qr-card__dots').getAttribute('d')).not.toBe('');
    });
});

describe('formatRoomCode', () => {
    it('splits a long code into two halves and leaves a short one whole', () => {
        expect(formatRoomCode('ABCDEFGH')).toBe('ABCD-EFGH');
        expect(formatRoomCode('ABCDEFG')).toBe('ABCD-EFG');
        expect(formatRoomCode('ABCDEF')).toBe('ABC-DEF');
        expect(formatRoomCode('ABCDE')).toBe('ABCDE');
        expect(formatRoomCode('K7Q4')).toBe('K7Q4');
    });
});
