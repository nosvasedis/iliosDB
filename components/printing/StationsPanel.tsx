import React, { useEffect, useState } from 'react';
import { labelsRpc, type StationStatus } from '../../features/printing/stations';
import { printerNames, thermalLabel, type ThermalModel } from '../../features/printing/thermal';
import type { Product } from '../../types';

const states: Record<string,string> = {
    waiting: 'Αναμονή', claimed: 'Παραλήφθηκε από PC', spooled: 'Στην ουρά Windows',
    error: 'Σφάλμα · έλεγξε τον εκτυπωτή', expired: 'Έληξε',
};
const button = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-100';

export default function StationsPanel() {
    const [status, setStatus] = useState<StationStatus>();
    const [error, setError] = useState('');
    const [name, setName] = useState('');
    const [key, setKey] = useState('');
    const [busy, setBusy] = useState(false);
    const refresh = async () => {
        try { setStatus(await labelsRpc('status')); }
        catch { setStatus(undefined); }
    };
    useEffect(() => {
        void refresh();
        const timer = setInterval(refresh, 10000);
        return () => clearInterval(timer);
    }, []);
    async function change(action: string, args: object) {
        setBusy(true);
        setError('');
        try {
            await labelsRpc(action, args);
            if (action === 'pair') { setName(''); setKey(''); }
            await refresh();
        } catch { setError('Η ενέργεια δεν επιβεβαιώθηκε. Έλεγξε τη σύνδεση και το ιστορικό.'); }
        finally { setBusy(false); }
    }
    if (!status?.profiles) return <p className="text-sm text-slate-500">Η κεντρική εκτύπωση USB δεν είναι διαθέσιμη. Παραμένει διαθέσιμη η εκτύπωση του browser.</p>;
    const admin = Array.isArray(status.stations);
    return <section className="space-y-4 rounded-2xl border bg-white p-5 text-slate-800">
        <h3 className="font-bold">Κεντρική εκτύπωση USB</h3>
        <p className="text-sm">Η αυτόματη εκτύπωση ισχύει για όλους τους σταθμούς. Χρησιμοποιεί τα σταθερά μεγέθη των οδηγών. Οι διαστάσεις παρακάτω αφορούν την εκτύπωση του browser.</p>
        {(['sato','tsc'] as ThermalModel[]).map(model => {
            const p = status.profiles[model];
            const retail = model === 'tsc';
            const sample = thermalLabel({ format: retail ? 'retail' : 'standard', quantity: 1, product: {sku:'TEST01'} as Product });
            return <div key={model} className="flex flex-wrap items-center gap-3 border-t pt-3">
                <div className="mr-auto">
                    <strong>{printerNames[model]}</strong> · {p.online ? 'Σε σύνδεση' : 'Εκτός σύνδεσης'}
                    <p className="text-sm">{retail ? 'Λιανική · 78 × 10 mm · εκτύπωση έως 72 mm' : 'Χονδρική · 30 × 15 mm'} · {p.enabled ? 'Αυτόματα' : 'Browser'}</p>
                </div>
                {admin && <>
                    <button type="button" className={button} disabled={busy} onClick={() => change('toggle', { model, enabled: !p.enabled })}>{p.enabled ? 'Χρήση browser' : 'Αυτόματη εκτύπωση'}</button>
                    <button type="button" className={button} disabled={busy || !p.online || !p.enabled} onClick={() => change('submit', {model,id:crypto.randomUUID(),pages:[{bits:sample.bits,count:1}]})}>Εκτύπωση 1 δοκιμής</button>
                </>}
            </div>;
        })}
        {admin && <details>
            <summary className="cursor-pointer font-semibold">Σταθμοί εκτύπωσης</summary>
            {status.stations?.map(s => <div key={s.fingerprint} className="my-2 flex items-center justify-between">
                {s.title} · {s.seen ? new Date(s.seen).toLocaleString('el-GR') : 'Δεν έχει συνδεθεί'}
                <button type="button" className={button} disabled={busy} onClick={() => window.confirm('Ανάκληση του σταθμού ' + s.title + ';') && change('forget',{key:s.fingerprint})}>Ανάκληση</button>
            </div>)}
            <div className="flex flex-wrap gap-2">
                <input className="rounded border p-2" placeholder="Όνομα PC" maxLength={60} value={name} onChange={e=>setName(e.target.value)}/>
                <input className="min-w-0 flex-1 rounded border p-2" placeholder="Κωδικός από το pair.txt" value={key} onChange={e=>setKey(e.target.value.trim())}/>
                <button type="button" className={button} disabled={busy || !name.trim() || !/^[a-f0-9]{64}$/.test(key)} onClick={()=>change('pair',{key,name})}>Προσθήκη PC</button>
            </div>
        </details>}
        {error && <p role="alert" className="text-red-700">{error}</p>}
        <details><summary className="cursor-pointer font-semibold">Πρόσφατες εκτυπώσεις</summary>
            {status.jobs?.map(j=><p key={j.id} className="mt-2 text-sm">{new Date(j.created).toLocaleString('el-GR')} · {printerNames[j.model]} × {j.copies} · {states[j.state]}</p>) ?? 'Καμία εκτύπωση'}
        </details>
    </section>;
}
