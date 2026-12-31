import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { ArrowLeftRight, ChevronRight, Store, Tag, type LucideIcon } from 'lucide-react';
import { RETAIL_MULTIPLIER, type OrderPriceMode } from '../../utils/orderPricing';
import { useUI } from '../UIProvider';
import BrandMark from '../ui/BrandMark';

/**
 * Which prices the seller's and the store's catalogue show, and the ones a new order of the seller starts with.
 * Orders that exist keep theirs, and each order has its own switch.
 */
const LABELS: Record<OrderPriceMode, { short: string; note: string; choice: string; hint: string; icon: LucideIcon }> = {
    wholesale: { short: 'Χονδρική', note: 'τιμές χονδρικής', choice: 'Τιμές χονδρικής', hint: 'Οι τιμές για τα καταστήματα', icon: Tag },
    retail: { short: 'Λιανική', note: 'τιμές λιανικής', choice: 'Τιμές λιανικής', hint: 'Οι τιμές για τον τελικό πελάτη', icon: Store },
};

interface PriceMode {
    mode: OrderPriceMode;
    multiplier: number;
    label: string;
    note: string;
    /** The app takes orders, so the choice covers the new ones too. */
    withOrders: boolean;
    setMode: (mode: OrderPriceMode) => void;
}

const PriceModeContext = createContext<PriceMode | null>(null);

/** Asks first, then shows the app. In memory on purpose: every opening and every sign-in asks again. */
export function PriceModeSession({ withOrders = false, children }: { withOrders?: boolean; children: React.ReactNode }) {
    const [mode, setMode] = useState<OrderPriceMode | null>(null);
    const value = useMemo<PriceMode | null>(() => mode && ({
        mode, setMode, withOrders, multiplier: mode === 'retail' ? RETAIL_MULTIPLIER : 1, label: LABELS[mode].short, note: LABELS[mode].note,
    }), [mode, withOrders]);
    if (!value) return <PriceModeGate withOrders={withOrders} onChoose={setMode} />;
    return <PriceModeContext.Provider value={value}>{children}</PriceModeContext.Provider>;
}

/** Throws without a provider: guessing here could show wholesale prices to the wrong person. */
export function usePriceMode(): PriceMode {
    const prices = useContext(PriceModeContext);
    if (!prices) throw new Error('usePriceMode must be used within PriceModeSession');
    return prices;
}

/** The first screen of every visit; no price is on screen before it is answered. */
function PriceModeGate({ withOrders, onChoose }: { withOrders: boolean; onChoose: (mode: OrderPriceMode) => void }) {
    return (
        <main className="flex h-dvh flex-col items-center overflow-y-auto bg-slate-50 px-5 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))] pt-[max(1.5rem,env(safe-area-inset-top,0px))] font-sans text-ink">
            <div className="my-auto w-full max-w-md">
                <BrandMark size={56} />
                <h1 className="mt-5 font-display text-2xl font-bold leading-tight text-slate-900">Ποιες τιμές να φαίνονται;</h1>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600">Ισχύει μέχρι να κλείσετε την εφαρμογή{withOrders ? ', και για τις νέες παραγγελίες' : ''}. Αλλάζει όποτε θέλετε από την Αρχική.</p>
                <div className="mt-6 space-y-3">
                    {(['wholesale', 'retail'] as const).map((mode) => {
                        const { icon: Icon, choice, hint } = LABELS[mode];
                        return (
                            <button key={mode} type="button" onClick={() => onChoose(mode)} className="flex min-h-20 w-full items-center gap-4 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-left outline-hidden transition-colors hover:border-laurel-500 hover:bg-laurel-50 active:bg-laurel-50 focus-visible:ring-2 focus-visible:ring-laurel-600">
                                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-laurel-100 text-laurel-700"><Icon size={20} aria-hidden /></span>
                                <span className="min-w-0 flex-1">
                                    <span className="block text-base font-semibold text-slate-900">{choice}</span>
                                    <span className="mt-0.5 block text-sm text-slate-500">{hint}</span>
                                </span>
                                <ChevronRight size={18} className="shrink-0 text-slate-400" aria-hidden />
                            </button>
                        );
                    })}
                </div>
            </div>
        </main>
    );
}

/** On the home page: says which prices are on and changes them, after a question. */
export function PriceModeSwitch({ className = '' }: { className?: string }) {
    const { mode, note, setMode, withOrders } = usePriceMode();
    const { confirm, showToast } = useUI();
    const next: OrderPriceMode = mode === 'retail' ? 'wholesale' : 'retail';
    const change = useCallback(async () => {
        const yes = await confirm({
            title: 'Αλλαγή τιμών',
            message: `Τώρα φαίνονται ${LABELS[mode].note}. Θέλετε να φαίνονται ${LABELS[next].note};${withOrders ? ' Με αυτές θα ξεκινούν και οι νέες παραγγελίες.' : ''}`,
            confirmText: LABELS[next].choice,
            cancelText: 'Ακύρωση',
        });
        if (yes !== true) return;
        setMode(next);
        showToast(`Φαίνονται ${LABELS[next].note}.`, 'success');
    }, [confirm, mode, next, setMode, showToast, withOrders]);
    return (
        <button type="button" onClick={() => void change()} title={`Αλλαγή σε ${LABELS[next].note}`} className={`inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-semibold text-slate-700 outline-hidden transition-colors hover:border-slate-300 hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-laurel-600 lg:min-h-10 ${className}`}>
            <span className="first-letter:uppercase">{note}</span>
            <ArrowLeftRight size={16} className="text-laurel-700" aria-hidden />
            <span className="sr-only">Αλλαγή</span>
        </button>
    );
}
