import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { QRCodeSVG } from 'qrcode.react';
import { Check, Copy, Download, QrCode, X } from 'lucide-react';

const LOGO_URL = 'https://c47ipy4nf5mpbbsp.public.blob.vercel-storage.com/images/logo-juowmusic.png';
const LOGO_FALLBACK = '/favicon.svg';

/** The logo as a data: URL. An <svg> that is rasterised for the PNG download cannot
 * load external images, so the logo has to be inlined; the same copy is used on screen. */
function useInlineLogo() {
  const [src, setSrc] = useState(null);
  useEffect(() => {
    let cancelled = false;
    const toDataUrl = async (url) => {
      const blob = await (await fetch(url, { mode: 'cors' })).blob();
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
    };
    toDataUrl(LOGO_URL)
      .catch(() => toDataUrl(LOGO_FALLBACK))
      .then((data) => !cancelled && setSrc(data))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  return src;
}
const QR_SIZE = 220;

/**
 * Share popup for a listening room: QR code (with JuowMusic logo in the
 * centre) + read-only link with Copy and PNG download buttons.
 * Controlled by the parent: pass `open` and `onClose`.
 */
export default function ShareRoomModal({ open, onClose, url }) {
  const shareUrl = url || (typeof window !== 'undefined' ? window.location.href : '');
  const [copied, setCopied] = useState(false);
  const qrWrapRef = useRef(null);
  const logo = useInlineLogo();

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!copied) return undefined;
    const t = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(t);
  }, [copied]);

  if (!open) return null;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
    } catch {
      // Clipboard blocked: the link input below is selectable by hand.
    }
  };

  // Rasterise the rendered SVG to a PNG canvas and trigger a download.
  const downloadPng = () => {
    const svg = qrWrapRef.current?.querySelector('svg');
    if (!svg) return;
    const scale = 4; // 4x for a crisp image when shared in chat apps
    const padding = 24;
    const size = QR_SIZE + padding * 2;
    const xml = new XMLSerializer().serializeToString(svg);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = size * scale;
      canvas.height = size * scale;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, padding * scale, padding * scale, QR_SIZE * scale, QR_SIZE * scale);
      canvas.toBlob((blob) => {
        if (!blob) return;
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'juowmusic-party-qr.png';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      }, 'image/png');
    };
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[400] grid place-items-center bg-black/70 p-4 backdrop-blur-sm"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Share listening room"
        className="w-full max-w-sm rounded-[4px] border border-white/20 bg-black p-5 text-white shadow-2xl"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="flex items-center gap-2 font-[family-name:var(--font-anton)] text-lg tracking-wide">
            <QrCode className="size-5 text-juow-accent" /> Share room
          </h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-[2px] p-1 text-white/60 hover:text-white">
            <X className="size-5" />
          </button>
        </div>

        {/* White quiet zone around the code so phone cameras read it easily. */}
        <div className="mx-auto w-fit rounded-[4px] bg-white p-4" ref={qrWrapRef}>
          <QRCodeSVG
            value={shareUrl}
            size={QR_SIZE}
            level="H"
            marginSize={0}
            bgColor="#ffffff"
            fgColor="#000000"
            imageSettings={logo ? { src: logo, height: 46, width: 46, excavate: true } : undefined}
          />
        </div>

        <p className="mt-3 text-center text-xs text-white/55">Scan with a phone camera to join this room.</p>

        <div className="mt-4 flex items-stretch gap-2">
          <input
            readOnly
            value={shareUrl}
            onFocus={(e) => e.target.select()}
            aria-label="Room link"
            className="h-9 min-w-0 flex-1 rounded-[2px] border border-white/20 bg-transparent px-3 text-xs text-white/80 outline-none focus:border-juow-accent"
          />
          <button
            type="button"
            onClick={copyLink}
            className="inline-flex h-9 w-24 items-center justify-center gap-1.5 rounded-[2px] border border-white/20 text-xs font-medium transition-colors hover:border-juow-accent hover:text-juow-accent"
          >
            {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            {copied ? 'Copied' : 'Copy link'}
          </button>
        </div>

        <button
          type="button"
          onClick={downloadPng}
          className="mt-2 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-[2px] bg-juow-accent text-xs font-semibold text-black transition-opacity hover:opacity-90"
        >
          <Download className="size-3.5" /> Download QR (PNG)
        </button>
      </div>
    </div>,
    document.body,
  );
}
