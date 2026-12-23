import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Printer, QrCode, X } from 'lucide-react';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import ViewportPortal from '../records/ViewportPortal';

export default function RepairQrButton({ code, customerName, variant = 'button' }: { code: string; customerName: string; variant?: 'button' | 'icon' }) {
  const [open, setOpen] = useState(false);
  const [imageUrl, setImageUrl] = useState('');

  useEscapeToClose(() => setOpen(false), !open);

  useEffect(() => {
    if (!open) return;
    let active = true;
    QRCode.toDataURL(`ilios:repair:${code}`, { width: 360, margin: 2, errorCorrectionLevel: 'M' })
      .then((url) => { if (active) setImageUrl(url); })
      .catch(() => { if (active) setImageUrl(''); });
    return () => { active = false; };
  }, [open, code]);

  return (
    <>
      {variant === 'icon' ? (
        <button type="button" onClick={() => setOpen(true)} aria-label="Ετικέτα QR" title="Ετικέτα QR" className="inline-grid h-10 w-10 shrink-0 place-items-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 sm:h-9 sm:w-9">
          <QrCode size={17} />
        </button>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center justify-center gap-2 h-10 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 sm:h-8">
          <QrCode size={14} /> QR
        </button>
      )}
      {open && (
        // Σε portal ώστε η εκτύπωση να μην κρύβεται μαζί με το πάνελ που το άνοιξε (print:hidden).
        <ViewportPortal>
          <div className="fixed inset-0 z-230 flex items-center justify-center bg-slate-900/40 p-4 print:bg-white" role="dialog" aria-modal="true" aria-label={`Ετικέτα Επισκευής ${code}`} onMouseDown={(event) => { if (event.target === event.currentTarget) setOpen(false); }}>
            <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-2xl print:shadow-none">
              <div className="mb-4 flex items-center justify-between print:hidden"><h2 className="font-display text-lg font-bold text-slate-900">Ετικέτα επισκευής</h2><button type="button" onClick={() => setOpen(false)} className="grid h-10 w-10 place-items-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 sm:h-9 sm:w-9" aria-label="Κλείσιμο"><X size={18} /></button></div>
              {imageUrl ? <img src={imageUrl} alt={`QR Επισκευής ${code}`} className="mx-auto h-64 w-64" /> : <div className="mx-auto flex h-64 w-64 items-center justify-center rounded-2xl bg-slate-50 text-sm text-slate-500">Δημιουργία QR…</div>}
              <div className="mt-3 font-mono text-2xl font-black tracking-wider text-slate-950">{code}</div>
              <div className="mt-1 text-sm font-bold text-slate-600">{customerName}</div>
              <button type="button" onClick={() => window.print()} className="mt-5 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-laurel-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-laurel-700 print:hidden"><Printer size={16} /> Εκτύπωση ετικέτας</button>
            </div>
          </div>
        </ViewportPortal>
      )}
    </>
  );
}
