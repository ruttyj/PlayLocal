// A QR code for a link, drawn as SVG by the qrcode library (no request to any QR service).
import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

export function QrCode({ value, size = 220 }) {
    const [svg, setSvg] = useState(null);

    useEffect(() => {
        let isCurrent = true;
        QRCode.toString(value, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#0b0d14', light: '#ffffff' } })
            .then((markup) => {
                if (isCurrent) {
                    setSvg(markup);
                }
            })
            .catch(() => setSvg(null));
        return () => {
            isCurrent = false;
        };
    }, [value]);

    return (
        <div
            className="rounded-md bg-white p-2"
            style={{ width: size, height: size }}
            role="img"
            aria-label={`QR code for ${value}`}
            // The markup is the library's own SVG for our own link; nothing user-typed goes in raw.
            dangerouslySetInnerHTML={svg ? { __html: svg } : undefined}
        />
    );
}
