import Spinner from './ui/Spinner';
import { formatCurrency, formatDecimal, formatNumber } from '../utils/numberFormat';
import { useId } from 'react';
import ReactDOM from 'react-dom';
import { Check, Gift, Lock, RefreshCw, Truck, type LucideIcon } from 'lucide-react';
import { PriceSyncPreview } from '../types';
import { useEscapeToClose } from '../hooks/useEscapeToClose';
import { Button, DIALOG, DialogFooter, DialogHeader, OVERLAY } from './ui/kit';

interface Props {
    isOpen: boolean;
    preview: PriceSyncPreview | null;
    onApply: () => void;
    onCancel: () => void;
    isApplying?: boolean;
}

type SkippedItem = PriceSyncPreview['itemsToSkip'][number];

const SKIP_GROUPS: Array<{ reason: SkippedItem['reason']; title: string; note: string; icon: LucideIcon; tone: string; quantityLabel: string }> = [
    { reason: 'already_shipped', title: 'Ήδη αποσταλμένα', note: 'Η τιμή παραμένει όπως καταχωρήθηκε στην αποστολή', icon: Truck, tone: 'text-sky-700', quantityLabel: 'Αποσταλμένα' },
    { reason: 'manual_override', title: 'Χειροκίνητα ορισμένες τιμές', note: 'Προστατεύονται από χειροκίνητη ρύθμιση', icon: Lock, tone: 'text-amber-800', quantityLabel: 'Ποσότητα' },
    { reason: 'gift_zero_eur', title: 'Δώρα (0 €)', note: 'Παραμένουν ως δώρο', icon: Gift, tone: 'text-slate-600', quantityLabel: 'Ποσότητα' },
];

const itemName = (item: { sku: string; variantSuffix?: string }) => `${item.sku}${item.variantSuffix ? ` (${item.variantSuffix})` : ''}`;
const GRID = 'grid grid-cols-[minmax(0,1fr)_5.5rem_5.5rem_5.5rem] items-center gap-3 px-5';

export default function PriceSyncPreviewModal({ isOpen, preview, onApply, onCancel, isApplying = false }: Props) {
    const titleId = useId();
    useEscapeToClose(onCancel, !isOpen || !preview || isApplying);

    if (!isOpen || !preview) return null;

    const totalDiff = preview.totalsAfter.total - preview.totalsBefore.total;
    const hasPriceIncrease = totalDiff > 0;
    const canApply = preview.updatedCount > 0;
    const diffTone = hasPriceIncrease ? 'text-red-700' : totalDiff < 0 ? 'text-emerald-700' : 'text-slate-900';

    return ReactDOM.createPortal(
        <div className={`fixed inset-0 z-700 flex items-center justify-center p-4 ${OVERLAY}`}>
            <div role="dialog" aria-modal="true" aria-labelledby={titleId} className={`${DIALOG} w-full max-w-2xl`}>
                <DialogHeader
                    icon={RefreshCw}
                    titleId={titleId}
                    title="Προεπισκόπηση συγχρονισμού τιμών"
                    description={`${formatNumber(preview.updatedCount)} θα ενημερωθούν · ${formatNumber(preview.skippedCount)} μένουν ως έχουν`}
                    onClose={onCancel}
                    closeDisabled={isApplying}
                />

                <div className="min-h-0 flex-1 overflow-y-auto">
                    {preview.itemsToChange.length > 0 && (
                        <section aria-label="Θα ενημερωθούν">
                            <div className={`${GRID} sticky top-0 z-10 border-b border-slate-200 bg-slate-50 py-2.5 text-xs font-semibold text-slate-500`}>
                                <span>Θα ενημερωθούν ({formatNumber(preview.itemsToChange.length)})</span>
                                <span className="text-right">Παλιά τιμή</span>
                                <span className="text-right">Νέα τιμή</span>
                                <span className="text-right">Διαφορά</span>
                            </div>
                            {preview.itemsToChange.map((item, idx) => {
                                const diff = item.newPrice - item.oldPrice;
                                return (
                                    <div key={idx} className={`${GRID} border-b border-slate-100 py-2.5 text-sm tabular-nums`}>
                                        <div className="min-w-0">
                                            <p className="break-words font-mono font-semibold text-slate-900">{itemName(item)}</p>
                                            <p className="text-xs text-slate-500">
                                                {[item.sizeInfo, item.quantity ? `Ποσότητα: ${formatNumber(item.quantity)}` : ''].filter(Boolean).join(' · ')}
                                            </p>
                                        </div>
                                        <span className="text-right text-slate-500">{formatCurrency(item.oldPrice)}</span>
                                        <span className="text-right font-semibold text-slate-900">{formatCurrency(item.newPrice)}</span>
                                        <span className={`text-right font-semibold ${diff > 0 ? 'text-red-700' : 'text-emerald-700'}`}>{diff > 0 ? '+' : ''}{formatDecimal(diff, 2)} €</span>
                                    </div>
                                );
                            })}
                        </section>
                    )}

                    {SKIP_GROUPS.map(({ reason, title, note, icon: Icon, tone, quantityLabel }) => {
                        const items = preview.itemsToSkip.filter((item) => item.reason === reason);
                        if (items.length === 0) return null;
                        return (
                            <section key={reason} aria-label={title}>
                                <div className="flex flex-wrap items-baseline gap-x-2 border-b border-slate-200 bg-slate-50 px-5 py-2.5 text-xs">
                                    <h3 className={`flex items-center gap-1.5 font-semibold ${tone}`}><Icon size={14} aria-hidden /> {title} ({formatNumber(items.length)})</h3>
                                    <p className="text-slate-600">{note}</p>
                                </div>
                                {items.map((item, idx) => (
                                    <div key={idx} className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-2.5 text-sm">
                                        <div className="min-w-0">
                                            <p className="break-words font-mono font-semibold text-slate-900">{itemName(item)}</p>
                                            <p className="text-xs text-slate-500">
                                                {[item.sizeInfo, item.quantity ? `${quantityLabel}: ${formatNumber(item.quantity)}` : ''].filter(Boolean).join(' · ')}
                                            </p>
                                        </div>
                                        <span className="shrink-0 tabular-nums text-slate-700">{formatCurrency(reason === 'gift_zero_eur' ? 0 : item.currentPrice)}</span>
                                    </div>
                                ))}
                            </section>
                        );
                    })}
                </div>

                <table className="w-full shrink-0 border-t border-slate-200 text-sm tabular-nums">
                    <thead className="text-xs font-semibold text-slate-500">
                        <tr><td className="px-5 pt-3" /><th scope="col" className="px-3 pt-3 text-right">Καθαρή αξία</th><th scope="col" className="px-3 pt-3 text-right">ΦΠΑ</th><th scope="col" className="px-5 pt-3 text-right">Σύνολο</th></tr>
                    </thead>
                    <tbody>
                        <tr className="text-slate-600">
                            <th scope="row" className="px-5 py-1 text-left font-medium">Πριν</th>
                            <td className="px-3 py-1 text-right">{formatCurrency(preview.totalsBefore.subtotal)}</td>
                            <td className="px-3 py-1 text-right">{formatCurrency(preview.totalsBefore.vat)}</td>
                            <td className="px-5 py-1 text-right">{formatCurrency(preview.totalsBefore.total)}</td>
                        </tr>
                        <tr className="text-slate-900">
                            <th scope="row" className="px-5 pb-3 pt-1 text-left font-semibold">Μετά</th>
                            <td className="px-3 pb-3 pt-1 text-right">{formatCurrency(preview.totalsAfter.subtotal)}</td>
                            <td className="px-3 pb-3 pt-1 text-right">{formatCurrency(preview.totalsAfter.vat)}</td>
                            <td className="px-5 pb-3 pt-1 text-right font-semibold">{formatCurrency(preview.totalsAfter.total)}</td>
                        </tr>
                    </tbody>
                </table>

                <DialogFooter>
                    <p className="mr-auto text-sm text-slate-600">
                        Αλλαγή συνόλου <strong className={`font-semibold tabular-nums ${diffTone}`}>{hasPriceIncrease ? '+' : totalDiff < 0 ? '−' : ''}{formatCurrency(Math.abs(totalDiff))}</strong>
                    </p>
                    <Button onClick={onCancel} disabled={isApplying}>Ακύρωση</Button>
                    <Button
                        variant="primary"
                        onClick={onApply}
                        disabled={isApplying || !canApply}
                        title={canApply ? undefined : 'Δεν υπάρχουν τιμές προς ενημέρωση'}
                    >
                        {isApplying ? <Spinner size={16} /> : <Check size={17} />}
                        {isApplying ? 'Εφαρμογή…' : 'Εφαρμογή αλλαγών'}
                    </Button>
                </DialogFooter>
            </div>
        </div>,
        document.body
    );
}
