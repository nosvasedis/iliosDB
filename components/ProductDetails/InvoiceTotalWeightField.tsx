import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { InvoiceTotalWeightResult } from '../../utils/invoiceTotalWeight';
import { DetailsButton, detailsMonoInputClass } from './detailsUi';

export default function InvoiceTotalWeightField({
    value,
    result,
    onChange,
    onClear,
}: {
    value: number | null | undefined;
    result: InvoiceTotalWeightResult;
    onChange: (value: number | null) => void;
    onClear: () => void;
}) {
    const sourceLabel = result.source === 'manual' ? 'Χειροκίνητο' : result.source === 'automatic' ? 'Αυτόματο' : 'Ελλιπές';
    const sourceClass = result.source === 'manual'
        ? 'bg-laurel-50 text-laurel-700'
        : result.source === 'automatic'
            ? 'bg-slate-100 text-slate-700'
            : 'bg-amber-100 text-amber-800';

    return (
        <div className={`${result.source === 'missing' ? 'rounded-xl bg-amber-50 p-3.5' : ''}`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <label className="text-xs font-semibold text-slate-600">Συνολικό βάρος (g)</label>
                    <p className="text-xs text-slate-500">Ανεξάρτητο από τους υπολογισμούς κόστους και παραγωγής.</p>
                </div>
                <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${sourceClass}`}>
                    {sourceLabel}
                </span>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
                <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    aria-label="Συνολικό βάρος (g)"
                    className={`${detailsMonoInputClass} max-w-xs`}
                    value={value ?? ''}
                    onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
                    placeholder={result.value === null ? 'Χειροκίνητη τιμή' : result.value.toLocaleString('el-GR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                />
                {value !== null && value !== undefined && (
                    <DetailsButton size="md" icon={RefreshCw} onClick={onClear}>Επιστροφή σε αυτόματο</DetailsButton>
                )}
            </div>
            {result.value !== null && (
                <p className="mt-1.5 text-xs text-slate-600">
                    Τιμή παραστατικού: {result.value.toLocaleString('el-GR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}gr
                </p>
            )}
            {result.missingItems.length > 0 && (
                <div className="mt-3 flex gap-2 text-xs text-amber-800">
                    <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                    <ul className="list-disc space-y-1 pl-4">
                        {result.missingItems.map((item) => <li key={item}>{item}</li>)}
                    </ul>
                </div>
            )}
        </div>
    );
}
