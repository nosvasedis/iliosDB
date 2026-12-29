import React, { useEffect, useState } from 'react';
import { Plus, Printer, RotateCcw, SlidersHorizontal } from 'lucide-react';
import {
    DEFAULT_TSC_CONFIG,
    labelsRpc,
    normalizeTscConfig,
    type StationStatus,
    type TscConfig,
    type TscEngine,
} from '../../features/printing/stations';
import { labelPrinter } from '../../features/printing/labelPrinter';
import { printerNames, type ThermalModel } from '../../features/printing/thermal';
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
const ENGINE_LABELS: Record<TscEngine, string> = {
    driver: 'Windows Driver (αρχικό)',
    tspl_gap: 'TSPL · Αισθητήρας κενού',
    tspl_pitch: 'TSPL · Σταθερό βήμα',
};
const time = (value: string) => new Date(value).toLocaleString('el-GR', { dateStyle: 'short', timeStyle: 'short' });
const SUMMARY = 'cursor-pointer text-sm font-semibold text-slate-800';

export default function StationsPanel() {
    const { confirm, showToast } = useUI();
    const [status, setStatus] = useState<StationStatus>();
    const [stale, setStale] = useState(false);
    const [name, setName] = useState('');
    const [key, setKey] = useState('');
    const [busy, setBusy] = useState(false);
    const [tscDraft, setTscDraft] = useState<TscConfig>(DEFAULT_TSC_CONFIG);
    const [tscDirty, setTscDirty] = useState(false);

    const refresh = async () => {
        // One missed answer keeps the last known picture instead of hiding the whole panel.
        try {
            const next = await labelsRpc('status');
            setStatus(next);
            setStale(false);
            setTscDirty(dirty => {
                if (!dirty && next?.profiles?.tsc) {
                    setTscDraft(normalizeTscConfig(next.profiles.tsc.config));
                }
                return dirty;
            });
        } catch { setStale(true); }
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
            if (action === 'configure') { setTscDirty(false); }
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
    if (!status?.profiles) return <p className="text-sm text-slate-500">Η κεντρική εκτύπωση USB δεν είναι διαθέσιμη. Παραμένει διαθέσιμη η εκτύπωση του browser.</p>;
    const admin = Array.isArray(status.stations);
    const savedTsc = normalizeTscConfig(status.profiles.tsc?.config);
    const tscOnline = Boolean(status.profiles.tsc?.online);

    const updateDraft = (patch: Partial<TscConfig>) => {
        setTscDraft(prev => ({ ...prev, ...patch }));
        setTscDirty(true);
    };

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
                        <p className="mt-0.5 text-sm text-slate-500">
                            {retail
                                ? `Λιανική · 78 × 10 mm · ${ENGINE_LABELS[savedTsc.engine]}${savedTsc.engine === 'tspl_pitch' ? ` (${savedTsc.pitchMm} mm)` : ''}`
                                : 'Χονδρική · 30 × 15 mm'} · {p.enabled ? 'Αυτόματη εκτύπωση' : 'Από τον browser'}
                        </p>
                    </div>
                    {admin && <div className="flex flex-wrap gap-2">
                        <Button variant="quiet" disabled={busy} onClick={() => change('toggle', { model, enabled: !p.enabled }, p.enabled ? 'Οι ετικέτες θα τυπώνονται από τον browser.' : 'Η αυτόματη εκτύπωση ενεργοποιήθηκε.')}>{p.enabled ? 'Χρήση browser' : 'Αυτόματη εκτύπωση'}</Button>
                        <Button icon={Printer} disabled={busy || !p.online || !p.enabled} onClick={() => labelPrinter.start([{ format: retail ? 'retail' : 'standard', quantity: 1, product: { sku: 'TEST01' } as Product }])}>Δοκιμή</Button>
                    </div>}
                </div>;
            })}
            {admin && <details className="py-4">
                <summary className={SUMMARY}>Συγχρονισμός TSC TTP-244 (TSPL &amp; Καλιμπράρισμα)</summary>
                <div className="mt-3 space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-sm">
                    <div className="grid gap-2 sm:grid-cols-3">
                        {([
                            ['driver', 'Windows Driver (αρχικό)', 'Η αρχική εκτύπωση μέσω οδηγού Windows. Επαναφορά με 1 κλικ.'],
                            ['tspl_gap', 'TSPL · Αισθητήρας κενού', 'Απευθείας TSPL με ακριβές κενό και χαμηλή ταχύτητα.'],
                            ['tspl_pitch', 'TSPL · Σταθερό βήμα', 'Αγνοεί τον αισθητήρα· προχωρά ακριβώς το βήμα του ρολού.'],
                        ] as const).map(([value, title, hint]) => (
                            <button
                                key={value}
                                type="button"
                                onClick={() => updateDraft({ engine: value })}
                                className={`rounded-md border p-2.5 text-left transition ${tscDraft.engine === value
                                    ? 'border-slate-900 bg-white ring-1 ring-slate-900'
                                    : 'border-slate-200 bg-white/60 hover:bg-white'}`}
                            >
                                <span className="block font-semibold text-slate-900">{title}</span>
                                <span className="mt-0.5 block text-xs text-slate-500">{hint}</span>
                            </button>
                        ))}
                    </div>

                    {tscDraft.engine !== 'driver' && (
                        <div className="grid gap-3 sm:grid-cols-3">
                            {tscDraft.engine === 'tspl_gap' ? (
                                <label className="block">
                                    <span className="mb-1 block text-xs font-medium text-slate-700">Κενό μεταξύ ετικετών (mm)</span>
                                    <input className={INPUT} type="number" step="0.1" min="0.5" max="10" value={tscDraft.gapMm}
                                        onChange={e => updateDraft({ gapMm: Number(e.target.value) })} />
                                </label>
                            ) : (
                                <label className="block">
                                    <span className="mb-1 block text-xs font-medium text-slate-700">Βήμα ετικέτας (mm · 10 ετ. / 10)</span>
                                    <input className={INPUT} type="number" step="0.05" min="8" max="25" value={tscDraft.pitchMm}
                                        onChange={e => updateDraft({ pitchMm: Number(e.target.value) })} />
                                </label>
                            )}
                            <label className="block">
                                <span className="mb-1 block text-xs font-medium text-slate-700">Ταχύτητα (1.5–5)</span>
                                <input className={INPUT} type="number" step="0.5" min="1.5" max="5" value={tscDraft.speed}
                                    onChange={e => updateDraft({ speed: Number(e.target.value) })} />
                            </label>
                            <label className="block">
                                <span className="mb-1 block text-xs font-medium text-slate-700">Ένταση / Density (1–15)</span>
                                <input className={INPUT} type="number" step="1" min="1" max="15" value={tscDraft.density}
                                    onChange={e => updateDraft({ density: Number(e.target.value) })} />
                            </label>
                            <label className="block">
                                <span className="mb-1 block text-xs font-medium text-slate-700">Μετατόπιση X (dots · ±80)</span>
                                <input className={INPUT} type="number" step="1" min="-80" max="80" value={tscDraft.shiftX}
                                    onChange={e => updateDraft({ shiftX: Number(e.target.value) })} />
                            </label>
                            <label className="block">
                                <span className="mb-1 block text-xs font-medium text-slate-700">Μετατόπιση Y (dots · ±40)</span>
                                <input className={INPUT} type="number" step="1" min="-40" max="40" value={tscDraft.shiftY}
                                    onChange={e => updateDraft({ shiftY: Number(e.target.value) })} />
                            </label>
                            <label className="block">
                                <span className="mb-1 block text-xs font-medium text-slate-700">Προσανατολισμός</span>
                                <select className={INPUT} value={tscDraft.direction}
                                    onChange={e => updateDraft({ direction: Number(e.target.value) === 0 ? 0 : 1 })}>
                                    <option value={1}>Κανονικός (1)</option>
                                    <option value={0}>Ανεστραμμένος (0)</option>
                                </select>
                            </label>
                        </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                        <Button
                            icon={SlidersHorizontal}
                            disabled={busy || !tscDirty}
                            onClick={() => change('configure', { model: 'tsc', config: normalizeTscConfig(tscDraft) }, 'Οι ρυθμίσεις του TSC TTP-244 αποθηκεύτηκαν.')}
                        >
                            Αποθήκευση
                        </Button>
                        <Button
                            variant="quiet"
                            disabled={busy || !tscOnline}
                            onClick={() => change('calibrate', { model: 'tsc' }, 'Εστάλη εντολή καλιμπραρίσματος (GAPDETECT) στον TSC TTP-244.')}
                        >
                            Καλιμπράρισμα αισθητήρα
                        </Button>
                        {savedTsc.engine !== 'driver' && (
                            <Button
                                variant="quiet"
                                icon={RotateCcw}
                                disabled={busy}
                                onClick={() => {
                                    const reverted = { ...savedTsc, engine: 'driver' as const };
                                    setTscDraft(reverted);
                                    void change('configure', { model: 'tsc', config: reverted }, 'Επαναφορά σε Windows Driver.');
                                }}
                            >
                                Επαναφορά σε Windows Driver
                            </Button>
                        )}
                    </div>
                </div>
            </details>}
            {admin && <details className="py-4">
                <summary className={SUMMARY}>Υπολογιστές με εκτυπωτή</summary>
                <div className="mt-2 divide-y divide-slate-100">
                    {status.stations?.map(s => <div key={s.fingerprint} className="flex items-center justify-between gap-3 py-2">
                        <span className="min-w-0"><span className="block truncate text-sm font-medium text-slate-900">{s.title}</span><span className="text-xs text-slate-500">{s.seen ? `Τελευταία επαφή ${time(s.seen)}` : 'Δεν έχει συνδεθεί'}</span></span>
                        <Button size="sm" variant="danger-quiet" disabled={busy} onClick={() => forget(s)}>Αποσύνδεση</Button>
                    </div>)}
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                    <input className={`${INPUT} sm:w-48`} aria-label="Όνομα PC" placeholder="Όνομα PC" maxLength={60} value={name} onChange={e => setName(e.target.value)} />
                    <input className={`${INPUT} min-w-0 sm:w-auto sm:flex-1`} aria-label="Κωδικός από το pair.txt" placeholder="Κωδικός από το pair.txt" value={key} onChange={e => setKey(e.target.value.trim())} />
                    <Button icon={Plus} disabled={busy || !name.trim() || !/^[a-f0-9]{64}$/.test(key)} onClick={() => change('pair', { key, name }, 'Το PC προστέθηκε.')}>Προσθήκη PC</Button>
                </div>
            </details>}
            <details className="pt-4">
                <summary className={SUMMARY}>Πρόσφατες εκτυπώσεις</summary>
                {status.jobs?.length ? <ul className="mt-2 divide-y divide-slate-100">
                    {status.jobs.map(j => <li key={j.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                        <span className="tabular-nums text-slate-700">
                            {time(j.created)} · {printerNames[j.model]} · {j.kind === 'calibrate' ? 'Καλιμπράρισμα αισθητήρα' : formatCount(j.copies, 'καρτελάκι', 'καρτελάκια')}
                        </span>
                        <StatusPill tone={states[j.state]?.tone}>{states[j.state]?.label ?? j.state}</StatusPill>
                    </li>)}
                </ul> : <p className="mt-2 text-sm text-slate-500">Καμία εκτύπωση τις τελευταίες 7 ημέρες.</p>}
            </details>
        </div>
    </Panel>;
}
