// Synthetic development fixture: the real print flow against a pretend station. Nothing leaves the page.
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import { supabase } from '../../lib/supabase';
import { INITIAL_SETTINGS } from '../../constants';
import { UIProvider, useUI } from '../../components/UIProvider';
import { PrintManager } from '../../components/PrintManager';
import StationsPanel from '../../components/printing/StationsPanel';
import type { PrintLabelItem } from '../../features/printing/printTypes';
import type { Product } from '../../types';

type Mode = 'ok' | 'slow' | 'error' | 'offline' | 'connection' | 'expired' | 'browser';
let mode: Mode = 'ok';
const asked: Record<string, number> = {};
const log: string[] = ((window as any).labelCalls = []);
(supabase as any).rpc = (_name: string, { action, args }: any) => ({
  abortSignal: async () => {
    log.push(action);
    await new Promise(resolve => setTimeout(resolve, 200));
    const no = (message: string, status: number) => ({ data: null, error: { message, code: status ? 'P0001' : '' }, status });
    if (mode === 'connection') return no('Failed to fetch', 0);
    const p = { enabled: mode !== 'browser', online: mode !== 'offline' };
    const ok = (data: unknown) => ({ data, error: null, status: 200 });
    if (action === 'status') return ok({
      profiles: { sato: p, tsc: p },
      stations: [{ fingerprint: 'a', title: 'Εργαστήριο', seen: new Date().toISOString(), devices: ['tsc'] }],
      jobs: ['spooled', 'error', 'expired', 'claimed'].map((state, i) => ({ id: String(i), state, created: new Date().toISOString(), model: i % 2 ? 'sato' : 'tsc', copies: i + 1 })),
    });
    if (action !== 'receipt') return ok(args.id ?? true);
    asked[args.id] = (asked[args.id] ?? 0) + 1;
    if (mode === 'expired' || mode === 'error') return ok(mode);
    return ok(asked[args.id] === 1 ? 'claimed' : mode === 'slow' ? 'waiting' : 'spooled');
  },
});

const item = (sku: string, quantity: number, format: 'retail' | 'standard' = 'retail'): PrintLabelItem => ({ product: { sku, selling_price: 40, variants: [] } as unknown as Product, quantity, format });
function Fixture() {
  const [items, setItems] = useState<PrintLabelItem[]>([]);
  const { showToast } = useUI();
  const none = () => undefined;
  const rest = Object.fromEntries(['Order', 'Orders', 'RemainingOrder', 'Shipment', 'Shipments', 'Offer', 'SupplierOrder', 'Proforma', 'LegalDocument'].map(name => [`set${name}ToPrint`, none])
    .concat(['Aggregated', 'Preparation', 'Technician', 'Assembly', 'PriceList', 'Analytics', 'SkuSales', 'PhotoCatalog', 'StageBatch'].map(name => [`set${name}PrintData`, none])).concat([['setOrderAnalyticsData', none]]));
  const button = (id: string, run: () => void) => <button key={id} id={id} type="button" onClick={run} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm">{id}</button>;
  return <div className="mx-auto max-w-4xl space-y-4 p-4">
    <div className="flex flex-wrap gap-2">
      {(['ok', 'slow', 'error', 'offline', 'connection', 'expired', 'browser'] as Mode[]).map(name => button(name, () => { mode = name; }))}
      {button('print', () => setItems([item('RN193', 3), item('DA100', 2)]))}
      {button('print-other', () => setItems([item('BR001', 1, 'standard')]))}
      {button('print-large', () => setItems([item('RN193', 1200)]))}
      {button('print-long', () => setItems([item('RN193', 2), item('WWWWWWWWWWWWWWWWWWWWWWWW', 1)]))}
      {button('toast', () => showToast('Η παραγγελία αποθηκεύτηκε.', 'success'))}
    </div>
    <StationsPanel />
    <PrintManager {...({ ...rest, settings: INITIAL_SETTINGS, products: [], materials: [], molds: [], printItems: items, setPrintItems: setItems } as unknown as React.ComponentProps<typeof PrintManager>)} />
  </div>;
}
createRoot(document.getElementById('root')!).render(<React.StrictMode><UIProvider><Fixture /></UIProvider></React.StrictMode>);
