import Spinner from './ui/Spinner';
import { protectOperation } from '../lib/appUpdates';
import { useRestartDraft } from '../hooks/useRestartBlocker';
import { formatCount, formatNumber } from '../utils/numberFormat';
import { getActiveMethodName, getPricingRules, getWholesaleMethod, pricingRulesMatch } from '../utils/pricingRules';
import { buildCatalogueRepricing, costPreviewItems, type CataloguePriceChange, type PricingCatalogSnapshot } from '../utils/catalogRepricing';
import { applyCatalogueRepricing, getPricingCatalogSnapshot } from '../lib/pricingRecalculation';
import { WholesaleLockMark } from './ProductDetails/WholesaleLocks';

import React, { useEffect, useState, useMemo } from 'react';
import { Product, GlobalSettings, Material, PriceSnapshot, PriceSnapshotItem } from '../types';
import { RefreshCw, CheckCircle, Euro, TrendingUp, Percent, History, Save, X, RotateCcw, Eye, Trash2, ArrowUpRight, ArrowDownRight, Search, Lock } from 'lucide-react';
import { formatCurrency, formatDecimal } from '../utils/pricingEngine';
import {
  buildBulkPricingPreview,
  BulkPricingItem,
  countManualSellingPrices,
  filterPricingList,
  flattenInventoryForPricing,
  getCommitCandidates,
  resolveManualPreview,
  formatPriceChangePercent,
  getPricingItemMargin,
  PricingListFilter,
  PricingMode,
  PricingSortBy,
  sortPricingList,
  summarizePricingPreview,
} from '../utils/bulkPricingPreview';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, supabase } from '../lib/supabase';
import { invalidateProductsAndCatalog } from '../lib/queryInvalidation';
import { useUI } from './UIProvider';
import DesktopPageHeader from './DesktopPageHeader';
import { useVirtualizer } from '@tanstack/react-virtual';
import EmptyState from './ui/EmptyState';
import { Button, FilterChip, IconButton, PageTabs, SearchField, SegmentedControl, TABLE_HEAD, TABLE_NUMBER, TABLE_ROW } from './ui/kit';

interface Props {
  products: Product[];
  settings: GlobalSettings;
  materials: Material[];
}

type Mode = PricingMode | 'history';
type MarkupMode = 'adjust' | 'target' | 'formula';

interface SnapshotComparisonItem extends PriceSnapshotItem {
    currentPrice: number;
    diff: number;
}

/** Shared by the head and the rows, so the amounts line up. */
const PRICE_GRID =
  'grid grid-cols-[minmax(0,1.6fr)_minmax(0,0.65fr)_minmax(0,0.75fr)_minmax(0,0.75fr)_minmax(0,0.85fr)_minmax(0,0.6fr)_5.5rem] items-center gap-3 px-4';

function Step({ number, title, children }: { number: number; title: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 px-4 py-3">
      <h2 className="mb-2 flex items-center gap-2 text-xs font-semibold text-slate-600">
        <span className="grid h-5 w-5 place-items-center rounded-full bg-slate-100 text-[11px] tabular-nums text-slate-700">{number}</span>
        {title}
      </h2>
      {children}
    </div>
  );
}

function SilverValue({ value }: { value: number }) {
  return (
    <p className="text-xl font-semibold leading-tight tabular-nums text-slate-900">
      {formatDecimal(value, 3)} <span className="text-sm font-medium text-slate-500">€/g</span>
    </p>
  );
}

export default function PricingManager({ products, settings, materials }: Props) {
  const [mode, setMode] = useState<Mode>('cost');
  const [markupMode, setMarkupMode] = useState<MarkupMode>('adjust');
  const [markupPercent, setMarkupPercent] = useState<number>(0);
  
  const [isCalculated, setIsCalculated] = useState(false);
  const [previewRows, setCalculatedData] = useState<BulkPricingItem[]>([]);
  
  /** What the cost preview was worked out from, and the exact rows it sends. */
  const [costPlan, setCostPlan] = useState<{ snapshot: PricingCatalogSnapshot; rows: CataloguePriceChange[] } | null>(null);
  const costRequest = React.useRef(0);
  const [isCalculating, setIsCalculating] = useState(false);
  const [isCommitting, setIsCommitting] = useState(false);
  const [processingSingleId, setProcessingSingleId] = useState<string | null>(null);
  
  const [searchTerm, setSearchTerm] = useState('');
  const [listFilter, setListFilter] = useState<PricingListFilter>('all');
  const [sortBy, setSortBy] = useState<PricingSortBy>('sku');
  const [includeManualPrices, setIncludeManualPrices] = useState(false);
  const calculatedData = useMemo(() => resolveManualPreview(previewRows, includeManualPrices), [previewRows, includeManualPrices]);

  const [isSnapshotting, setIsSnapshotting] = useState(false);
  const [snapshotNote, setSnapshotNote] = useState('');
  const [selectedSnapshot, setSelectedSnapshot] = useState<PriceSnapshot | null>(null);
  const [comparisonItems, setComparisonItems] = useState<SnapshotComparisonItem[]>([]);
  const [isLoadingSnapshotItems, setIsLoadingSnapshotItems] = useState(false);
    useRestartDraft('Σημείωση τιμών', snapshotNote, { busy: isCommitting || isSnapshotting || !!processingSingleId });


  const queryClient = useQueryClient();
  const { showToast, confirm } = useUI();
  const parentRef = React.useRef<HTMLDivElement>(null);
  const isPriceList = mode !== 'history';
  const pricingMode: PricingMode = mode === 'selling' ? 'selling' : 'cost';
  const methodName = getActiveMethodName(settings);

  // A preview belongs to the settings it was calculated with. Any change asks for a new one.
  const pricingBasis = JSON.stringify([settings.silver_price_gram, getWholesaleMethod(settings), getPricingRules(settings)]);
  useEffect(() => {
    costRequest.current++;
    setIsCalculating(false);
    setCostPlan(null);
    setIsCalculated(false);
    setCalculatedData([]);
    setIncludeManualPrices(false);
  }, [pricingBasis, markupMode, markupPercent]);

  const { data: snapshots, isLoading: loadingSnapshots } = useQuery({ 
      queryKey: ['price_snapshots'], 
      queryFn: api.getPriceSnapshots,
      enabled: mode === 'history'
  });

  const switchMode = (newMode: Mode) => {
    costRequest.current++;
    setIsCalculating(false);
    setCostPlan(null);
    setMode(newMode);
    setIsCalculated(false);
    setCalculatedData([]);
    setMarkupPercent(0);
    setMarkupMode('adjust');
    setIncludeManualPrices(false);
    setListFilter('all');
    setSortBy('sku');
    setSearchTerm('');
    setSelectedSnapshot(null);
  };

  const variantCodes = useMemo(() => new Set(products.filter(p => p.variants?.length).map(p => p.sku)), [products]);
  const manualPriceCount = useMemo(() => countManualSellingPrices(products), [products]);

  const flattenedInventory = useMemo(
    () => flattenInventoryForPricing(products, pricingMode),
    [products, pricingMode],
  );

  const showPreview = (items: BulkPricingItem[]) => {
    setIncludeManualPrices(false);
    setSearchTerm('');
    setCalculatedData(items);
    setIsCalculated(true);
    setListFilter('all');
  };

  const handleRecalculate = async () => {
    if (mode === 'selling') {
      showPreview(buildBulkPricingPreview(products, settings, materials, { markupMode, markupPercent }));
      return;
    }
    // Costs are written over the whole catalogue, so they are worked out from what the database holds right now.
    const request = ++costRequest.current;
    setIsCalculating(true);
    try {
      const snapshot = await getPricingCatalogSnapshot();
      if (request !== costRequest.current) return;
      if (Number(snapshot.settings.silver_price_gram) !== settings.silver_price_gram
        || getWholesaleMethod(snapshot.settings) !== getWholesaleMethod(settings)
        || !pricingRulesMatch(snapshot.settings.pricing_rules, settings.pricing_rules)) {
        void queryClient.invalidateQueries({ queryKey: ['settings'] });
        throw new Error('Οι ρυθμίσεις τιμολόγησης άλλαξαν. Υπολογίστε ξανά.');
      }
      const plan = buildCatalogueRepricing(snapshot, { costOnly: true });
      setCostPlan({ snapshot, rows: plan.rows });
      showPreview(costPreviewItems(plan));
    } catch (error) {
      if (request === costRequest.current) showToast(error instanceof Error ? error.message : 'Δεν υπολογίστηκε το κόστος.', 'error');
    } finally {
      if (request === costRequest.current) setIsCalculating(false);
    }
  };

  const writeWholesale = async (items: BulkPricingItem[]) => {
    const { error, data } = await protectOperation(async () => await supabase.rpc('apply_wholesale_changes', {
      changes: items.map(item => ({
        sku: item.masterSku, suffix: item.variantSuffix, previous: item.currentPrice,
        price: item.newPrice, manual: item.isManualPrice,
      })),
    }));
    if (error) throw new Error(error.message);
    if (data !== items.length) throw new Error('Δεν επαληθεύτηκε το πλήθος των τιμών.');
  };

  /** All or nothing. The database refuses it if anything in the catalogue changed since the preview, and keeps the previous values. */
  const writeCosts = async (items: BulkPricingItem[]) => {
    if (!costPlan) return;
    const ids = new Set(items.map(item => JSON.stringify([item.masterSku, item.variantSuffix])));
    const rows = costPlan.rows.filter(row => ids.has(JSON.stringify([row.sku, row.suffix])));
    await protectOperation(() => applyCatalogueRepricing(costPlan.snapshot, rows));
  };

  const handleSingleUpdate = async (item: BulkPricingItem) => {
    if (item.lock || isCommitting || !item.hasChange) return;
    if (item.isManualPrice && !await confirm({
      title: 'Αντικατάσταση χειροκίνητης τιμής',
      message: `${item.sku} · ${formatCurrency(item.currentPrice)} → ${formatCurrency(item.newPrice)}. Η τιμή θα γίνει αυτόματη.`,
      confirmText: 'Αντικατάσταση',
    })) return;
    setProcessingSingleId(item.id);

    try {
      await (mode === 'selling' ? writeWholesale([item]) : writeCosts([item]));
      await invalidateProductsAndCatalog(queryClient);
      showToast(`${item.sku}: Ενημερώθηκε${item.newPrice === item.currentPrice ? '' : ` σε ${formatCurrency(item.newPrice)}`}.`, 'success');
      cancelPreview();
    } catch (error) {
      console.error(error);
      showToast(error instanceof Error ? error.message : 'Σφάλμα ενημέρωσης.', 'error');
    } finally {
      setProcessingSingleId(null);
    }
  };

  const activeList = isCalculated ? calculatedData : flattenedInventory;
  const previewSummary = useMemo(
    () => (isCalculated ? summarizePricingPreview(calculatedData) : null),
    [isCalculated, calculatedData],
  );
  const filteredList = useMemo(() => {
    const filtered = filterPricingList(activeList, isCalculated ? listFilter : 'all', searchTerm);
    return sortPricingList(filtered, sortBy);
  }, [activeList, isCalculated, listFilter, searchTerm, sortBy]);

  useEffect(() => { if (parentRef.current) parentRef.current.scrollTop = 0; }, [listFilter, searchTerm, isCalculated]);

  // Virtualizer for the massive list
  const rowVirtualizer = useVirtualizer({
    count: filteredList.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 56, // Height of row
    overscan: 20
  });

  const commitPrices = async () => {
    if (!isPriceList) return;

    const updatesToApply = getCommitCandidates(calculatedData);
    const count = updatesToApply.length;

    if (count === 0) {
      showToast('Δεν υπάρχουν αλλαγές προς ενημέρωση.', 'info');
      return;
    }

    const manualIncluded = updatesToApply.filter((item) => item.isManualPrice).length;
    const yes = await confirm({
      title: mode === 'cost' ? 'Ενημέρωση κόστους' : 'Ενημέρωση Τιμών Χονδρικής',
      message:
        mode === 'cost'
          ? `Θα ενημερωθούν κόστος και εργατικά σε ${formatCount(count, 'κωδικό', 'κωδικούς')}, με ασήμι ${formatDecimal(settings.silver_price_gram, 3)} €/g. Οι τιμές χονδρικής και τα χειροκίνητα εργατικά δεν αλλάζουν.`
          : `Θα αλλάξουν ${formatNumber(count)} τιμές σε ολόκληρη την προεπισκόπηση, ανεξάρτητα από τα φίλτρα. ${manualIncluded ? formatNumber(manualIncluded) + ' χειροκίνητες θα γίνουν αυτόματες.' : 'Οι χειροκίνητες διατηρούνται.'} Οι κλειδωμένες εξαιρούνται πάντα. Πριν από την αλλαγή κρατιέται αντίγραφο στο Ιστορικό.`,
      confirmText: 'Ενημέρωση',
    });

    if (!yes) return;

    setIsCommitting(true);
    try {
      if (mode === 'selling') {
        // Without a copy to return to, nothing changes.
        await protectOperation(() => api.createPriceSnapshot(`Αυτόματο, πριν από αλλαγή σε ${formatCount(count, 'τιμή', 'τιμές')}`, products));
        void queryClient.invalidateQueries({ queryKey: ['price_snapshots'] });
        await writeWholesale(updatesToApply);
      } else {
        await writeCosts(updatesToApply);
        const { error } = await supabase
          .from('global_settings')
          .update({ last_calc_silver_price: settings.silver_price_gram })
          .eq('id', 1);
        if (error) throw new Error('Το κόστος ενημερώθηκε, αλλά δεν αποθηκεύτηκε η νέα βάση ασημιού.');
        await queryClient.invalidateQueries({ queryKey: ['settings'] });
      }

      await invalidateProductsAndCatalog(queryClient);
      cancelPreview();
      showToast(mode === 'cost'
        ? `Ενημερώθηκε το κόστος σε ${formatCount(count, 'κωδικό', 'κωδικούς')}. Για νέες τιμές πώλησης, συνεχίστε στη «Χονδρική».`
        : `Ενημερώθηκαν ${formatCount(count, 'τιμή', 'τιμές')} χονδρικής.`, 'success');
    } catch (err) {
      console.error(err);
      showToast(err instanceof Error ? err.message : 'Σφάλμα κατά την ενημέρωση.', 'error');
      cancelPreview();
      await invalidateProductsAndCatalog(queryClient);
    } finally {
      setIsCommitting(false);
    }
  };

  const pendingCommitCount = previewSummary?.willUpdate ?? 0;

  const handleCreateSnapshot = async () => {
      setIsSnapshotting(true);
      try {
          await api.createPriceSnapshot(snapshotNote || `Χειροκίνητο αντίγραφο - ${new Date().toLocaleDateString('el-GR')}`, products);
          queryClient.invalidateQueries({ queryKey: ['price_snapshots'] });
          setSnapshotNote('');
          showToast("Το αντίγραφο ασφαλείας δημιουργήθηκε!", "success");
      } catch (err) {
          showToast("Σφάλμα κατά τη δημιουργία αντιγράφου.", "error");
      } finally {
          setIsSnapshotting(false);
      }
  };

  const viewSnapshotDetails = async (snap: PriceSnapshot) => {
    setIsLoadingSnapshotItems(true);
    setSelectedSnapshot(snap);
    try {
        const items = await api.getPriceSnapshotItems(snap.id);
        
        const bySku = new Map(products.map(p => [p.sku, p]));
        const comparison: SnapshotComparisonItem[] = items.map(item => {
            let currentPrice = 0;
            const p = bySku.get(item.product_sku);
            // The empty suffix is the plain finish; null is the code's own price.
            if (item.variant_suffix !== null) {
                const v = p?.variants?.find(varnt => varnt.suffix === item.variant_suffix);
                currentPrice = v?.selling_price || 0;
            } else {
                currentPrice = p?.selling_price || 0;
            }
            return {
                ...item,
                currentPrice,
                diff: currentPrice - item.price
            };
        });
        setComparisonItems(comparison);
    } catch (err) {
        showToast("Σφάλμα κατά τη φόρτωση του αντιγράφου.", "error");
    } finally {
        setIsLoadingSnapshotItems(false);
    }
  };

  const handleDeleteSnapshot = async (snap: PriceSnapshot) => {
      const yes = await confirm({
          title: 'Διαγραφή Αντιγράφου',
          message: 'Θέλετε να διαγράψετε οριστικά αυτό το αντίγραφο τιμών;',
          isDestructive: true
      });
      if (!yes) return;
      try {
          await api.deletePriceSnapshot(snap.id);
          queryClient.invalidateQueries({ queryKey: ['price_snapshots'] });
          if (selectedSnapshot?.id === snap.id) setSelectedSnapshot(null);
          showToast('Το αντίγραφο διαγράφηκε.', 'info');
      } catch (err) {
          showToast("Σφάλμα διαγραφής.", "error");
      }
  };

  const handleRevert = async (snap: PriceSnapshot) => {
      const yes = await confirm({
          title: 'Επαναφορά Τιμών',
          message: `Οι κλειδωμένες τιμές θα διατηρηθούν. Θέλετε να επαναφέρετε τις υπόλοιπες τιμές χονδρικής σε αυτές που ίσχυαν στις ${new Date(snap.created_at).toLocaleDateString('el-GR')};`,
          isDestructive: true,
          confirmText: 'Επαναφορά'
      });
      if (!yes) return;
      setIsCommitting(true);
      try {
          const restored = await api.revertToPriceSnapshot(snap.id);
          await invalidateProductsAndCatalog(queryClient);
          showToast('Επαναφορά σε ' + formatNumber(restored) + ' τιμές. Οι κλειδωμένες διατηρήθηκαν.', 'success');
      } catch (err) {
          showToast("Σφάλμα κατά την επαναφορά.", "error");
      } finally {
          setIsCommitting(false);
      }
  };

  const cancelPreview = () => {
    setCostPlan(null);
    setIsCalculated(false);
    setCalculatedData([]);
    setIncludeManualPrices(false);
    setListFilter('all');
  };

  const silverChange = settings.silver_price_gram - settings.last_calc_silver_price;
  const silverChanged = Number.isFinite(silverChange) && Math.abs(silverChange) >= 0.0005;
  const priceName = mode === 'cost' ? 'Κόστος' : 'Χονδρική';
  const filterHint = !isCalculated ? null
    : listFilter === 'locked' ? 'Μένουν πάντα ίδιες. Τις ξεκλειδώνετε από την καρτέλα του κωδικού, στις τιμές χονδρικής.'
    : listFilter === 'manual' ? (includeManualPrices ? 'Όσες διαφέρουν θα αλλάξουν και θα υπολογίζονται πάλι αυτόματα.' : 'Τις έχετε ορίσει εσείς, γι’ αυτό μένουν ίδιες.')
    : listFilter === 'changes' && searchTerm.trim() ? 'Η αναζήτηση αλλάζει μόνο τι βλέπετε. Η εφαρμογή αφορά όλες τις τιμές προς αλλαγή.'
    : null;

  return (
    <div className="flex h-[calc(100dvh-4rem)] min-h-0 flex-col gap-4">
      <DesktopPageHeader
        icon={Euro}
        title="Διαχείριση Τιμών"
        padding="compact"
        tail={isPriceList ? (
          <Button
            onClick={handleCreateSnapshot}
            disabled={isSnapshotting}
            title="Αποθηκεύει τις σημερινές τιμές χονδρικής, ώστε να μπορείτε να επιστρέψετε σε αυτές"
          >
            {isSnapshotting ? <Spinner size={16} /> : <Save size={16} />}
            Αντίγραφο τιμών
          </Button>
        ) : undefined}
        below={(
          <PageTabs<Mode>
            label="Ενότητες τιμών"
            value={mode}
            onChange={switchMode}
            options={[
              { value: 'cost', label: 'Κόστος', icon: RefreshCw },
              { value: 'selling', label: 'Χονδρική', icon: TrendingUp },
              { value: 'history', label: 'Ιστορικό', icon: History },
            ]}
          />
        )}
      />

      {isPriceList && (
        <>
          {/* The sequence: what applies today → what changes → what it does, with the button that does it. */}
          <section
            aria-label="Αλλαγή τιμών"
            className="grid shrink-0 grid-cols-1 divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white md:grid-cols-[minmax(0,0.75fr)_minmax(0,1.35fr)_minmax(0,1.3fr)] md:divide-x md:divide-y-0"
          >
            <Step number={1} title={mode === 'cost' ? 'Σημερινή βάση' : 'Σημερινές τιμές'}>
              {mode === 'cost' ? (
                <>
                  <SilverValue value={settings.last_calc_silver_price} />
                  <p className="mt-1 text-xs text-slate-500">Τιμή ασημιού του τελευταίου υπολογισμού</p>
                </>
              ) : (
                <>
                  <p className="text-xl font-semibold leading-tight tabular-nums text-slate-900">
                    {formatNumber(activeList.length)} <span className="text-sm font-medium text-slate-500">τιμές χονδρικής</span>
                  </p>
                  <p className="mt-1 text-xs text-slate-500">Κάθε παραλλαγή μετρά ξεχωριστά. Εξαιρούνται στοιχεία και υπηρεσίες.</p>
                  {!isCalculated && manualPriceCount > 0 && (
                    <p className="mt-1 text-xs font-medium text-amber-800">
                      {formatCount(manualPriceCount, 'χειροκίνητη τιμή', 'χειροκίνητες τιμές')}
                    </p>
                  )}
                </>
              )}
            </Step>

            <Step number={2} title={mode === 'cost' ? 'Νέα βάση' : 'Αλλαγή'}>
              {mode === 'cost' ? (
                <>
                  <SilverValue value={settings.silver_price_gram} />
                  <p className={`mt-1 text-xs ${silverChanged ? 'font-semibold text-amber-800' : 'text-slate-500'}`}>
                    {silverChanged
                      ? `${silverChange > 0 ? '+' : ''}${formatDecimal(silverChange, 3)} €/g από τη βάση${settings.last_calc_silver_price > 0 ? ` (${silverChange > 0 ? '+' : ''}${formatDecimal((silverChange / settings.last_calc_silver_price) * 100, 1)}%)` : ''}`
                      : 'Ίδια με τη σημερινή βάση'}
                  </p>
                </>
              ) : (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <SegmentedControl<MarkupMode>
                    size="sm"
                    label="Τρόπος αλλαγής"
                    value={markupMode}
                    onChange={(next) => { setMarkupMode(next); setMarkupPercent(next === 'target' ? 60 : 0); }}
                    options={[
                      { value: 'adjust', label: 'Αναπροσαρμογή' },
                      { value: 'target', label: 'Στόχος' },
                      { value: 'formula', label: methodName },
                    ]}
                  />
                  {markupMode !== 'formula' ? (
                    <label className="flex items-center gap-2 text-xs text-slate-500">
                      <span className="relative block w-24">
                        <input
                          type="number"
                          value={markupPercent}
                          onChange={(e) => setMarkupPercent(parseFloat(e.target.value) || 0)}
                          aria-label={markupMode === 'adjust' ? 'Ποσοστό αναπροσαρμογής' : 'Στόχος περιθωρίου'}
                          className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-3 pr-7 text-sm font-semibold tabular-nums text-slate-900 outline-hidden transition-colors hover:border-slate-300 focus:border-laurel-500 focus:ring-3 focus:ring-laurel-500/15"
                          placeholder="0"
                        />
                        <Percent className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={14} aria-hidden />
                      </span>
                      {markupMode === 'adjust' ? 'στις σημερινές τιμές' : 'περιθώριο'}
                    </label>
                  ) : (
                    <p className="text-xs text-slate-600">
                      {getWholesaleMethod(settings) === 'cost_multiplier' ? 'Συνολικό κόστος × 2,2' : <>(Μη-Μέταλλο ×{formatNumber(getPricingRules(settings).ilios_labor_material_multiplier)}) + Ασήμι + (Βάρος ×{formatNumber(getPricingRules(settings).ilios_weight_surcharge)})</>}
                      {' · '}Ασήμι {formatDecimal(settings.silver_price_gram, 3)} €/g
                    </p>
                  )}
                </div>
              )}
            </Step>

            <Step number={3} title={isCalculated ? 'Εφαρμογή' : 'Προεπισκόπηση'}>
              {!isCalculated ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="min-w-0 flex-1 basis-40 text-xs text-slate-500">{mode === 'cost' ? 'Κόστος και εργατικά σε όλο τον κατάλογο. Η χονδρική δεν αλλάζει.' : 'Δείτε πρώτα τις νέες τιμές. Τίποτα δεν αλλάζει πριν από την εφαρμογή.'}</p>
                  <Button variant="primary" disabled={isCalculating} onClick={handleRecalculate}>
                    {isCalculating ? <Spinner size={16} /> : mode === 'cost' ? <RefreshCw size={16} /> : <TrendingUp size={16} />}
                    {isCalculating ? 'Υπολογισμός…' : mode === 'cost' ? 'Υπολογισμός κόστους' : 'Υπολογισμός τιμών'}
                  </Button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {mode === 'selling' && !!previewSummary?.manual && (
                    <label className="flex w-fit cursor-pointer items-center gap-2 text-xs text-slate-700">
                      <input type="checkbox" disabled={isCommitting} checked={includeManualPrices} onChange={e => { setIncludeManualPrices(e.target.checked); setListFilter('manual'); setSearchTerm(''); }} className="h-4 w-4 shrink-0 accent-ink" />
                      Αλλαγή και στις χειροκίνητες τιμές
                    </label>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                    <p role="status" className="min-w-0 flex-1 basis-32 text-xs text-slate-600">
                      {isCommitting ? 'Αποθήκευση όλων μαζί…'
                        : pendingCommitCount === 0 ? (mode === 'cost' ? 'Κόστος και εργατικά είναι ήδη ενημερωμένα.' : 'Καμία τιμή δεν χρειάζεται αλλαγή.')
                          : <>Αλλαγή σε <strong className="font-semibold text-slate-900">{mode === 'cost' ? formatCount(pendingCommitCount, 'κωδικό', 'κωδικούς') : formatCount(pendingCommitCount, 'τιμή', 'τιμές')}</strong>.</>}
                    </p>
                    <div className="flex items-center gap-1">
                      <Button variant="quiet" onClick={cancelPreview} disabled={isCommitting}>Ακύρωση</Button>
                      <Button variant="primary" onClick={commitPrices} disabled={isCommitting || !!processingSingleId || pendingCommitCount === 0}>
                        {isCommitting ? <Spinner size={16} /> : <CheckCircle size={16} />}
                        Εφαρμογή ({formatNumber(pendingCommitCount)})
                      </Button>
                    </div>
                  </div>
                </div>
              )}
            </Step>
          </section>

          <section aria-label="Κωδικοί και τιμές" className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white">
            <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-slate-200 px-3 py-2.5">
              {isCalculated && previewSummary ? (
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Φίλτρο προεπισκόπησης">
                  <FilterChip active={listFilter === 'all'} onClick={() => setListFilter('all')} count={previewSummary.total}>Σύνολο</FilterChip>
                  {(previewSummary.willUpdate > 0 || listFilter === 'changes') && <FilterChip active={listFilter === 'changes'} onClick={() => setListFilter('changes')} count={previewSummary.willUpdate} dot="bg-emerald-600">Προς αλλαγή</FilterChip>}
                  {(previewSummary.unchanged > 0 || listFilter === 'unchanged') && <FilterChip active={listFilter === 'unchanged'} onClick={() => setListFilter('unchanged')} count={previewSummary.unchanged}>Ίδια τιμή</FilterChip>}
                  {previewSummary.manual > 0 && <FilterChip active={listFilter === 'manual'} onClick={() => setListFilter('manual')} count={previewSummary.manual} dot="bg-amber-500">Χειροκίνητες</FilterChip>}
                  {previewSummary.locked > 0 && <FilterChip active={listFilter === 'locked'} onClick={() => setListFilter('locked')} count={previewSummary.locked} icon={Lock}>Κλειδωμένες</FilterChip>}
                </div>
              ) : (
                <h2 className="px-1 text-sm font-semibold text-slate-900">
                  Όλοι οι κωδικοί <span className="font-medium tabular-nums text-slate-500">{formatNumber(filteredList.length)}</span>
                </h2>
              )}
              <div className="ml-auto flex min-w-0 flex-wrap items-center gap-2">
                {isCalculated && searchTerm.trim() && (
                  <span role="status" className="text-xs tabular-nums text-slate-500">{formatCount(filteredList.length, 'αποτέλεσμα', 'αποτελέσματα')}</span>
                )}
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as PricingSortBy)}
                  aria-label="Ταξινόμηση"
                  className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-hidden transition-colors hover:border-slate-300 focus:border-laurel-500"
                >
                  <option value="sku">Κωδικός (Α-Ω)</option>
                  <option value="diff_desc">Μεγαλύτερη διαφορά</option>
                  {mode === 'selling' && <option value="margin_asc">Μικρότερο περιθώριο</option>}
                </select>
                <SearchField skuAware value={searchTerm} onChange={setSearchTerm} label="Αναζήτηση κωδικού" placeholder="Αναζήτηση…" className="w-52" />
              </div>
            </div>

            {filterHint && <p className="shrink-0 border-b border-slate-200 px-4 py-2 text-xs text-slate-500">{filterHint}</p>}
            <div className="custom-scrollbar min-h-0 flex-1 overflow-auto" ref={parentRef}>
              <div className={`${PRICE_GRID} sticky top-0 z-10 h-9 border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500`}>
                <div>Κωδικός</div>
                <div className="text-right">{mode === 'selling' ? 'Κόστος' : ''}</div>
                <div className="text-right">{isCalculated ? `${priceName} σήμερα` : priceName}</div>
                <div className="text-right">{mode === 'cost' ? 'Νέο κόστος' : 'Νέα τιμή'}</div>
                <div className="text-right">Διαφορά</div>
                <div className="text-right">{mode === 'selling' ? 'Περιθώριο' : ''}</div>
                <div className="text-right">Ενέργειες</div>
              </div>
              {filteredList.length === 0 ? (
                <EmptyState icon={Search} title="Δεν βρέθηκαν αποτελέσματα." variant="plain" size="compact" />
              ) : (
                <div style={{ height: `${rowVirtualizer.getTotalSize()}px`, width: '100%', position: 'relative' }}>
                  {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                    const item = filteredList[virtualRow.index];
                    const diff = item.newPrice - item.currentPrice;
                    const isProcessing = processingSingleId === item.id;
                    const margin = mode === 'selling' ? getPricingItemMargin(item) : 0;
                    const isProtected = item.status === 'manual_protected';

                    return (
                      <div
                        key={virtualRow.key}
                        className={`${PRICE_GRID} absolute left-0 top-0 w-full border-b border-slate-100 transition-colors ${isProtected ? 'bg-amber-50/60 hover:bg-amber-50' : 'hover:bg-slate-50'}`}
                        style={{
                          height: `${virtualRow.size}px`,
                          transform: `translateY(${virtualRow.start}px)`
                        }}
                      >
                        <div className="min-w-0">
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="truncate font-mono text-sm font-semibold text-slate-900">{item.sku}</span>
                            {item.lock ? (
                              <WholesaleLockMark lock={item.lock} className="text-xs" />
                            ) : item.isManualPrice && (
                              <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-amber-800">
                                Χειροκίνητη
                              </span>
                            )}
                          </div>
                          <div className="truncate text-xs text-slate-500">
                            {item.isVariant ? 'Παραλλαγή · ' : item.isBase ? 'Βασικός κωδικός · ' : ''}{item.name !== item.category ? `${item.name} · ` : ''}{item.category}
                          </div>
                        </div>
                        <div className="text-right text-sm tabular-nums text-slate-500">{mode === 'selling' ? formatCurrency(item.costBasis) : ''}</div>
                        <div className="text-right text-sm tabular-nums text-slate-600">{formatCurrency(item.currentPrice)}</div>
                        <div className={`text-right text-sm tabular-nums ${item.hasChange ? 'font-semibold text-slate-900' : 'text-slate-500'}`}>
                          {isCalculated ? formatCurrency(item.newPrice) : '—'}
                        </div>
                        <div className="text-right text-xs tabular-nums">
                          {item.hasChange && diff === 0 && <span className="text-slate-600">Μόνο εργατικά</span>}
                          {item.hasChange && diff !== 0 && (
                            <div className={`flex items-center justify-end gap-1 text-sm font-semibold ${(diff > 0) === (mode === 'cost') ? 'text-red-700' : 'text-emerald-700'}`}>
                              {diff > 0 ? <ArrowUpRight size={14} aria-hidden /> : <ArrowDownRight size={14} aria-hidden />}
                              {diff > 0 ? '+' : '−'}{formatDecimal(Math.abs(diff), 2)}€
                              <span className="text-xs font-medium">({formatPriceChangePercent(item.currentPrice, item.newPrice)})</span>
                            </div>
                          )}
                          {isCalculated && !item.hasChange && <span className="text-slate-500">{item.lock || isProtected ? 'Διατηρείται' : 'Ίδια τιμή'}</span>}
                        </div>
                        <div className="text-right text-sm tabular-nums">
                          {mode === 'selling' && (
                            <span className={margin < 30 ? 'font-semibold text-red-700' : 'text-slate-700'}>{formatDecimal(margin, 1)}%</span>
                          )}
                        </div>
                        <div className="flex items-center justify-end gap-0.5">
                          {isCalculated && item.hasChange && <IconButton
                            icon={isProcessing ? Spinner : RefreshCw}
                            label={`Ενημέρωση μόνο του ${item.sku}`}
                            size="sm"
                            onClick={() => handleSingleUpdate(item)}
                            disabled={isCommitting || !!processingSingleId}
                          />}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        </>
      )}

      {mode === 'history' && (
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-5 md:grid-cols-[minmax(17rem,1fr)_minmax(0,2fr)]">
          <section aria-label="Λίστα αντιγράφων" className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white">
            <h2 className="font-display flex h-14 shrink-0 items-center border-b border-slate-200 px-4 text-lg font-bold text-slate-900">Αντίγραφα τιμών</h2>
            <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto">
              {loadingSnapshots ? <Spinner className="mx-auto mt-10 text-slate-400" /> : snapshots?.map(snap => {
                const isSelected = selectedSnapshot?.id === snap.id;
                return (
                  <div
                    key={snap.id}
                    onClick={() => viewSnapshotDetails(snap)}
                    className={`cursor-pointer border-b border-l-2 border-b-slate-100 px-4 py-3 transition-colors ${isSelected ? 'border-l-laurel-500 bg-laurel-50' : 'border-l-transparent hover:bg-slate-50'}`}
                  >
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-sm font-semibold tabular-nums text-slate-900">{new Date(snap.created_at).toLocaleDateString('el-GR')}</span>
                      <span className="text-xs tabular-nums text-slate-500">{formatCount(snap.item_count, 'είδος', 'είδη')}</span>
                    </div>
                    <p className="mt-0.5 text-sm text-slate-600">{snap.notes}</p>
                    <div className="-ml-2.5 mt-1.5 flex items-center gap-1">
                      <Button size="sm" variant="quiet" icon={Eye} onClick={(e) => { e.stopPropagation(); viewSnapshotDetails(snap); }}>Προβολή</Button>
                      <Button size="sm" variant="danger-quiet" icon={RotateCcw} onClick={(e) => { e.stopPropagation(); handleRevert(snap); }}>Επαναφορά</Button>
                      <IconButton icon={Trash2} label="Διαγραφή αντιγράφου" size="sm" danger className="ml-auto" onClick={(e) => { e.stopPropagation(); handleDeleteSnapshot(snap); }} />
                    </div>
                  </div>
                );
              })}
              {snapshots?.length === 0 && <EmptyState icon={History} title="Δεν υπάρχουν αντίγραφα." variant="plain" size="compact" />}
            </div>
          </section>

          <section aria-label="Σύγκριση αντιγράφου" className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white">
            {selectedSnapshot ? (
              <>
                <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-2.5">
                  <div className="min-w-0">
                    <h2 className="font-display text-lg font-bold text-slate-900">Σύγκριση με τις σημερινές τιμές</h2>
                    <p className="truncate text-xs text-slate-500">{new Date(selectedSnapshot.created_at).toLocaleString('el-GR')} · {selectedSnapshot.notes}</p>
                  </div>
                  <IconButton icon={X} label="Κλείσιμο σύγκρισης" onClick={() => setSelectedSnapshot(null)} />
                </div>
                <div className="custom-scrollbar min-h-0 flex-1 overflow-auto">
                  {isLoadingSnapshotItems ? <div className="flex justify-center p-20"><Spinner className="text-slate-400" /></div> : (
                    <table className="w-full text-left text-sm">
                      <thead className={`sticky top-0 ${TABLE_HEAD}`}>
                        <tr>
                          <th className="px-4 py-2.5">Κωδικός / Παραλλαγή</th>
                          <th className="px-4 py-2.5 text-right">Τιμή αντιγράφου</th>
                          <th className="px-4 py-2.5 text-right">Σημερινή τιμή</th>
                          <th className="px-4 py-2.5 text-right">Διαφορά</th>
                        </tr>
                      </thead>
                      <tbody>
                        {comparisonItems.map(item => {
                          const hasDiff = Math.abs(item.diff) > 0.01;
                          return (
                            <tr key={item.id} className={TABLE_ROW}>
                              <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">{item.product_sku}{item.variant_suffix || ''}{item.variant_suffix === null && variantCodes.has(item.product_sku) && <span className="ml-2 font-sans text-xs font-normal text-slate-500">Βασικός κωδικός</span>}</td>
                              <td className={`px-4 py-2.5 text-slate-600 ${TABLE_NUMBER}`}>{formatDecimal(item.price, 2)}€</td>
                              <td className={`px-4 py-2.5 font-semibold text-slate-900 ${TABLE_NUMBER}`}>{formatDecimal(item.currentPrice, 2)}€</td>
                              <td className={`px-4 py-2.5 ${TABLE_NUMBER} ${hasDiff ? (item.diff > 0 ? 'font-semibold text-emerald-700' : 'font-semibold text-red-700') : 'text-slate-400'}`}>
                                {hasDiff ? (
                                  <span className="inline-flex items-center justify-end gap-1">
                                    {item.diff > 0 ? <ArrowUpRight size={14} aria-hidden /> : <ArrowDownRight size={14} aria-hidden />}
                                    {item.diff > 0 ? '+' : '−'}{formatDecimal(Math.abs(item.diff), 2)}€
                                  </span>
                                ) : '—'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              </>
            ) : (
              <EmptyState
                icon={History}
                title="Επιλέξτε ένα αντίγραφο"
                hint="Για να δείτε πώς έχουν αλλάξει οι τιμές από τότε μέχρι σήμερα."
                variant="plain"
                className="flex-1"
              />
            )}
          </section>
        </div>
      )}
    </div>
  );
}
