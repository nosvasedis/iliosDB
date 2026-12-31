import React, { useEffect, useState } from 'react';
import { Plus, Printer } from 'lucide-react';
import { labelsRpc, type StationStatus } from '../../features/printing/stations';
import { RETAIL_ROLLS, readRetailRoll } from '../../features/printing/retailRolls';
import { labelPrinter } from '../../features/printing/labelPrinter';
import { printerNames, type ThermalModel } from '../../features/printing/thermal';
import { useSettings } from '../../hooks/api/useSettings';
import type { Product } from '../../types';
import { formatCount } from '../../utils/numberFormat';
import { useUI } from '../UIProvider';
import { Button, INPUT, Panel, StatusPill, type Tone } from '../ui/kit';

const states: Record<string, { label: string; tone: Tone }> = {
    waiting: { label: 'Αναμονή', tone: 'info' },
    claimed: { label: 'Παραλήφθηκε από PC', tone: 'info' },
    spooled: { label: 'Στην ουρά Windows', tone: 'success' },
    error: { label: 'Σφάλμα εκτυπωτή', tone: 'danger' },
    expired: { label: 'Έληξε χωρίς εκτύπωση', tone: 'warning' },
};
const time = (value: string) => new Date(value).toLocaleString('el-GR', { dateStyle: 'short', timeStyle: 'short' });
const SUMMARY = 'cursor-pointer max-md:py-3 text-sm font-semibold text-slate-800';

export default function StationsPanel() {
    const { confirm, showToast } = useUI();
    const roll = readRetailRoll(useSettings().data?.retail_label_roll);
    const [status, setStatus] = useState<StationStatus>();
    const [stale, setStale] = useState(false);
    const [name, setName] = useState('');
    const [key, setKey] = useState('');
    const [busy, setBusy] = useState(false);
    const refresh = async () => {
        // One missed answer keeps the last known picture instead of hiding the whole panel.
        try { setStatus(await labelsRpc('status')); setStale(false); }
        catch { setStale(true); }
    };
    useEffect(() => {
        void refresh();
        const timer = setInterval(refresh, 10000);
        return () => clearInterval(timer);
    }, []);
    async function change(action: string, args: object, done: string) {
        setBusy(true);
        try {
            await labelsRpc(action, args);
            if (action === 'pair') { setName(''); setKey(''); }
            showToast(done, 'success');
            await refresh();
        } catch { showToast('Η αλλαγή δεν επιβεβαιώθηκε. Έλεγξε τη σύνδεση και δοκίμασε ξανά.', 'error'); }
        finally { setBusy(false); }
    }
    async function forget(station: { title: string; fingerprint: string }) {
        const agreed = await confirm({
            title: 'Αποσύνδεση PC', isDestructive: true, confirmText: 'Αποσύνδεση',
            message: `Το «${station.title}» δεν θα τυπώνει πια καρτελάκια. Για να συνδεθεί ξανά θα χρειαστεί ο κωδικός του.`,
        });
        if (agreed) await change('forget', { key: station.fingerprint }, 'Το PC αποσυνδέθηκε.');
    }
    if (!status && !stale) return <p role="status" className="text-sm text-slate-500">Έλεγχος εκτυπωτών…</p>;
    if (!status?.profiles) return <p className="text-sm text-slate-500">Η κεντρική εκτύπωση USB δεν είναι διαθέσιμη. Παραμένει διαθέσιμη η εκτύπωση του browser.</p>;
    const admin = Array.isArray(status.stations);
    return <Panel
        title="Εκτυπωτές ετικετών"
        description="Τυπώνουν απευθείας από κάθε συσκευή, στα σταθερά μεγέθη των οδηγών. Οι διαστάσεις παρακάτω αφορούν την εκτύπωση του browser."
        actions={stale ? <StatusPill tone="warning">Χωρίς σύνδεση</StatusPill> : undefined}
    >
        <div className="divide-y divide-slate-100">
            {(['sato', 'tsc'] as ThermalModel[]).map(model => {
                const p = status.profiles[model];
                const retail = model === 'tsc';
                return <div key={model} className="flex flex-wrap items-center gap-3 pb-4 pt-4 first:pt-0">
                    <div className="mr-auto min-w-0">
                        <p className="flex flex-wrap items-center gap-2 font-semibold text-slate-900">{printerNames[model]}
                            <StatusPill tone={p.online ? 'success' : 'neutral'}>{p.online ? 'Σε σύνδεση' : 'Εκτός σύνδεσης'}</StatusPill>
                        </p>
                        <p className="mt-0.5 text-sm text-slate-500">{retail ? `Λιανική · Ρολό ${roll} · ${RETAIL_ROLLS[roll].size}` : 'Χονδρική · 30 × 15 mm'} · {p.enabled ? 'Αυτόματη εκτύπωση' : 'Από τον browser'}</p>
                    </div>
                    {admin && <div className="flex flex-wrap gap-2">
                        <Button variant="quiet" disabled={busy} onClick={() => change('toggle', { model, enabled: !p.enabled }, p.enabled ? 'Οι ετικέτες θα τυπώνονται από τον browser.' : 'Η αυτόματη εκτύπωση ενεργοποιήθηκε.')}>{p.enabled ? 'Χρήση browser' : 'Αυτόματη εκτύπωση'}</Button>
                        <Button icon={Printer} disabled={busy || !p.online || !p.enabled} onClick={() => labelPrinter.start([{ format: retail ? 'retail' : 'standard', quantity: 1, product: { sku: 'TEST01' } as Product }])}>Δοκιμή</Button>
                    </div>}
                </div>;
            })}
            {admin && <details className="py-4 max-md:py-1 max-md:open:pb-4">
                <summary className={SUMMARY}>Υπολογιστές με εκτυπωτή</summary>
                <div className="mt-2 divide-y divide-slate-100">
                    {status.stations?.map(s => <div key={s.fingerprint} className="flex items-center justify-between gap-3 py-2">
                        <span className="min-w-0"><span className="block truncate text-sm font-medium text-slate-900">{s.title}</span><span className="text-xs text-slate-500">{s.seen ? `Τελευταία επαφή ${time(s.seen)}` : 'Δεν έχει συνδεθεί'}</span></span>
                        <Button size="sm" variant="danger-quiet" disabled={busy} onClick={() => forget(s)}>Αποσύνδεση</Button>
                    </div>)}
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                    <input className={`${INPUT} max-md:h-11 max-md:text-base sm:w-48`} aria-label="Όνομα PC" placeholder="Όνομα PC" maxLength={60} value={name} onChange={e => setName(e.target.value)} />
                    <input className={`${INPUT} max-md:h-11 max-md:text-base min-w-0 sm:w-auto sm:flex-1`} aria-label="Κωδικός από το pair.txt" placeholder="Κωδικός από το pair.txt" value={key} onChange={e => setKey(e.target.value.trim())} />
                    <Button icon={Plus} disabled={busy || !name.trim() || !/^[a-f0-9]{64}$/.test(key)} onClick={() => change('pair', { key, name }, 'Το PC προστέθηκε.')}>Προσθήκη PC</Button>
                </div>
            </details>}
            <details className="pt-4 max-md:pt-1">
                <summary className={SUMMARY}>Πρόσφατες εκτυπώσεις</summary>
                {status.jobs?.length ? <ul className="mt-2 divide-y divide-slate-100">
                    {status.jobs.map(j => <li key={j.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                        <span className="tabular-nums text-slate-700">{time(j.created)} · {printerNames[j.model]} · {formatCount(j.copies, 'καρτελάκι', 'καρτελάκια')}</span>
                        <StatusPill tone={states[j.state]?.tone}>{states[j.state]?.label ?? j.state}</StatusPill>
                    </li>)}
                </ul> : <p className="mt-2 text-sm text-slate-500">Καμία εκτύπωση τις τελευταίες 7 ημέρες.</p>}
            </details>
        </div>
    </Panel>;
}
