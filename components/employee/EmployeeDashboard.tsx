import React, { useDeferredValue, useMemo, useState } from 'react';
import { CheckCircle2, ChevronRight } from 'lucide-react';
import type { Product, ProductVariant } from '../../types';
import type { EmployeePage } from '../../surfaces/pageIds';
import { buildConsignmentAccounts, bundleConsignments } from '../../features/consignments';
import { useConsignmentData } from '../../hooks/api/useConsignments';
import { useCustomers } from '../../hooks/api/useOrders';
import { useMaterials } from '../../hooks/api/useMaterials';
import { useProductionBatches } from '../../hooks/api/useProductionBatches';
import { useProducts } from '../../hooks/api/useProducts';
import { useRepairData } from '../../hooks/api/useRepairs';
import { findProductByScannedCode } from '../../utils/pricingEngine';
import BarcodeScanner from '../BarcodeScanner';
import { LookupResults, NewestStrip } from '../catalog/ProductLookup';
import { PriceModeSwitch, usePriceMode } from '../catalog/priceMode';
import HomeHeader from '../shell/HomeHeader';
import { useViewport } from '../shell/viewport';
import EmptyState from '../ui/EmptyState';
import type { Tone } from '../ui/kit';
import { useUI } from '../UIProvider';
import EmployeeProductDetails from './EmployeeProductDetails';
import { getStoreCatalogIndex } from './storeCatalog';
import { buildStoreTasks, findStoreMatches, newestStoreProducts, type StoreMatch } from './storeHome';

interface Props {
    onNavigate: (page: EmployeePage) => void;
    setPrintItems?: (items: { product: Product; variant?: ProductVariant; quantity: number; format?: 'standard' | 'simple' | 'retail' }[]) => void;
}

const NO_PRODUCTS: Product[] = [];
const PANEL = 'divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white';
const FOCUS = 'outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-laurel-500';
const DOT: Record<Tone, string> = {
    neutral: 'bg-slate-400', success: 'bg-emerald-500', warning: 'bg-amber-500', danger: 'bg-red-600', info: 'bg-sky-500', external: 'bg-violet-500', brand: 'bg-gold-500',
};

/** The counter: look up a piece without leaving the page, then what waits for us today. */
export default function EmployeeDashboard({ onNavigate, setPrintItems }: Props) {
    const { showToast } = useUI();
    const { hasRail } = useViewport();
    const { multiplier } = usePriceMode();
    const productsQuery = useProducts();
    const { data: materials } = useMaterials();
    const { data: customers } = useCustomers();
    const consignments = useConsignmentData(true);
    const repairs = useRepairData(true);
    const production = useProductionBatches();

    const [query, setQuery] = useState('');
    const deferredQuery = useDeferredValue(query);
    const [scanning, setScanning] = useState(false);
    const [opened, setOpened] = useState<{ product: Product; variantIndex: number } | null>(null);
    const openMatch = (match: StoreMatch) => setOpened({ product: match.product, variantIndex: match.variantIndex });

    const products = productsQuery.data ?? NO_PRODUCTS;
    const index = useMemo(() => getStoreCatalogIndex(products, materials || []), [products, materials]);
    const { matches, total } = useMemo(() => findStoreMatches(index, deferredQuery, multiplier), [index, deferredQuery, multiplier]);
    const newest = useMemo(() => newestStoreProducts(index), [index]);

    const tasks = useMemo(() => {
        const names = new Map((customers || []).map((customer) => [customer.id, customer.full_name]));
        return buildStoreTasks({
            accounts: buildConsignmentAccounts(bundleConsignments(consignments.data)),
            repairs: repairs.data?.repairItems || [],
            batches: production.data || [],
            customerName: (id) => names.get(id) || 'Πελάτης',
        });
    }, [consignments.data, customers, production.data, repairs.data]);
    const sources = [consignments, repairs, production];
    const failed = sources.some((source) => source.isError && !source.data);
    const loading = !failed && sources.some((source) => !source.data);

    const handleScan = (code: string) => {
        const match = findProductByScannedCode(code, products);
        if (!match) {
            showToast(`Ο κωδικός ${code} δεν βρέθηκε.`, 'error');
            return;
        }
        setScanning(false);
        setOpened({ product: match.product, variantIndex: Math.max(0, (match.product.variants || []).findIndex((variant) => variant.suffix === (match.variant?.suffix || ''))) });
    };

    const today = (
        <div className="space-y-8 lg:space-y-10">
            <section className="min-w-0">
                <h2 className="mb-3 font-display text-lg font-bold text-slate-900">Χρειάζονται ενέργεια</h2>
                {tasks.length > 0 && (
                    <ul className={PANEL}>
                        {tasks.map((task) => (
                            <li key={task.id}>
                                <button type="button" onClick={() => onNavigate(task.page)} className={`flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-slate-50 ${FOCUS}`}>
                                    <span className={`h-2 w-2 shrink-0 rounded-full ${DOT[task.tone]}`} aria-hidden />
                                    <span className="min-w-0 flex-1">
                                        <span className="block text-sm font-semibold text-slate-900">{task.title}</span>
                                        <span className="block truncate text-xs text-slate-500">{task.detail}</span>
                                    </span>
                                    <ChevronRight size={17} className="shrink-0 text-slate-400" aria-hidden />
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
                {failed ? (
                    <p role="alert" className={`text-sm text-red-700 ${tasks.length > 0 ? 'mt-2' : ''}`}>Δεν φορτώθηκαν όλες οι εκκρεμότητες. Ελέγξτε τη σύνδεση.</p>
                ) : tasks.length === 0 ? (
                    <EmptyState icon={CheckCircle2} size="compact" title={loading ? 'Φόρτωση…' : 'Όλα τακτοποιημένα'} hint={loading ? undefined : 'Δεν περιμένει παράδοση, έλεγχος ή είσπραξη.'} />
                ) : null}
            </section>

            <NewestStrip items={newest} priceMultiplier={multiplier} onOpen={openMatch} />
        </div>
    );

    return (
        <div className="flex h-full min-h-0 flex-col bg-slate-50">
            <HomeHeader search={query} onSearch={setQuery} onScan={() => setScanning(true)} actions={hasRail ? <PriceModeSwitch /> : undefined} />
            {hasRail ? null : <div className="shrink-0 px-3 pb-4 min-[400px]:px-4"><PriceModeSwitch className="w-full" /></div>}
            <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain">
                <div className="px-3 pb-8 min-[400px]:px-4 lg:px-1">
                    {deferredQuery.trim()
                        ? <LookupResults matches={matches} total={total} loading={productsQuery.isLoading} priceMultiplier={multiplier} onOpen={openMatch} onShowAll={() => onNavigate('registry')} />
                        : today}
                </div>
            </div>

            {scanning && <BarcodeScanner onScan={handleScan} onClose={() => setScanning(false)} />}
            {opened && <EmployeeProductDetails {...opened} products={products} onSelectProduct={(product, variantIndex) => setOpened({ product, variantIndex })} onClose={() => setOpened(null)} setPrintItems={setPrintItems} />}
        </div>
    );
}
