import QRCode from 'qrcode';
import React, { useEffect, useState } from 'react';

const QR_SIZE_PX = 164;

// Dark modules on nothing: the light behind them, and the clear border round them, are .qr's ivory card.
const QR_OPTIONS = {
    type: 'svg',
    margin: 0,
    errorCorrectionLevel: 'M',
    color: { dark: '#1a1d27', light: '#0000' },
};

/**
 * `url` as a QR code, drawn as SVG so it needs no canvas and stays sharp at any size. `label` says
 * what it is for screen readers.
 * @param {{ url: string, label: string }} props
 */
export default function QrCode({ url, label }) {
    const [image, setImage] = useState(null);

    useEffect(() => {
        let isCurrent = true;

        QRCode.toString(url, QR_OPTIONS)
            .then((svg) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`)
            .catch(() => null)
            .then((src) => {
                if (isCurrent) {
                    setImage({ url, src });
                }
            });

        return () => {
            isCurrent = false;
        };
    }, [url]);

    // Nothing until this URL's code is ready, so a stale code is never shown for a new link.
    if (!image || image.url !== url) {
        return <div className="qr-placeholder" style={{ width: QR_SIZE_PX, height: QR_SIZE_PX }} />;
    }
    if (image.src === null) {
        return <p role="alert" className="error-text">Couldn&apos;t draw the QR code. Share the link instead.</p>;
    }

    return <img className="qr" src={image.src} alt={label} width={QR_SIZE_PX} height={QR_SIZE_PX} />;
}
