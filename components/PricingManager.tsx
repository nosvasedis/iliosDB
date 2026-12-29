import Spinner from './ui/Spinner';
import { protectOperation } from '../lib/appUpdates';
import { useRestartDraft } from '../hooks/useRestartBlocker';
import { formatCount, formatNumber } from '../utils/numberFormat';
import { getActiveMethodName, getPricingRules, getWholesaleMethod } from '../utils/pricingRules';
import CatalogueRepricingPanel from './CatalogueRepricingPanel';

import React, { useEffect, useState, useMemo } from 'react';
import { Product, GlobalSettings, Material, PriceSnapshot, PriceSnapshotItem } from '../types';
import { BookOpen, RefreshCw, CheckCircle, Euro, TrendingUp, Percent, History, Save, X, RotateCcw, Eye, Trash2, ArrowUpRight, ArrowDownRight, Search, Lock, ChevronDown, ChevronUp, Wand2 } from 'lucide-react';
import { formatCurrency, formatDecimal, getSuggestedWholesalePriceForProduct } from '../utils/pricingEngine';
import {
  buildBulkPricingPreview,
  BulkPricingItem,
  countManualSellingPrices,
  filterPricingList,
  flattenInventoryForPricing,
  getCommitCandidates,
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
import { Button, FilterChip, IconButton, PageTabs, ProgressBar, SearchField, SegmentedControl, TABLE_HEAD, TABLE_NUMBER, TABLE_ROW } from './ui/kit';

interface Props {
  products: Product[];
  settings: GlobalSettings;
  materials: Material[];
}

type Mode = 'cost' | 'selling' | 'catalogue' | 'history';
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
  const [calculatedData, setCalculatedData] = useState<BulkPricingItem[]>([]);
  
  // Update state for batching
  const [isCommitting, setIsCommitting] = useState(false);
  const [progress, setProgress] = useState<{ current: number, total: number, failed: number } | null>(null);
  const [processingSingleId, setProcessingSingleId] = useState<string | null>(null);
  
  const [searchTerm, setSearchTerm] = useState('');
  const [listFilter, setListFilter] = useState<PricingListFilter>('all');
  const [sortBy, setSortBy] = useState<PricingSortBy>('sku');
  const [forceApplyFormula, setForceApplyFormula] = useState(false);
  const [includeManualPrices, setIncludeManualPrices] = useState(false);
  const [manualPanelOpen, setManualPanelOpen] = useState(false);

  const [isSnapshotting, setIsSnapshotting] = useState(false);
  const [snapshotNote, setSnapshotNote] = useState('');
  const [selectedSnapshot, setSelectedSnapshot] = useState<PriceSnapshot | null>(null);
  const [comparisonItems, setComparisonItems] = useState<SnapshotComparisonItem[]>([]);
  const [isLoadingSnapshotItems, setIsLoadingSnapshotItems] = useState(false);
    useRestartDraft('Σημείωση τιμών', snapshotNote, { busy: isCommitting || isSnapshotting || !!processingSingleId });


  const queryClient = useQueryClient();
  const { showToast, confirm } = useUI();
  const parentRef = React.useRef<HTMLDivElement>(null);
  const isPriceList = mode === 'cost' || mode === 'selling';
  const pricingMode: PricingMode = mode === 'selling' ? 'selling' : 'cost';
  const methodName = getActiveMethodName(settings);

  // A preview belongs to the settings it was calculated with. Any change asks for a new one.
  const pricingBasis = JSON.stringify([settings.silver_price_gram, getWholesaleMethod(settings), getPricingRules(settings)]);
  useEffect(() => {
    setIsCalculated(false);
    setCalculatedData([]);
  }, [pricingBasis]);

  const { data: snapshots, isLoading: loadingSnapshots } = useQuery({ 
      queryKey: ['price_snapshots'], 
      queryFn: api.getPriceSnapshots,
      enabled: mode === 'history'
  });

  const switchMode = (newMode: Mode) => {
    setMode(newMode);
    setIsCalculated(false);
    setCalculatedData([]);
    setMarkupPercent(0);
    setMarkupMode('adjust');
    setForceApplyFormula(false);
    setIncludeManualPrices(false);
    setListFilter('all');
    setSearchTerm('');
    setSelectedSnapshot(null);
  };

  const manualPriceCount = useMemo(() => countManualSellingPrices(products), [products]);

  const flattenedInventory = useMemo(
    () => flattenInventoryForPricing(products, pricingMode),
    [products, pricingMode],
  );

  const handleRecalculate = () => {
    if (!isPriceList) return;

    const items = buildBulkPricingPreview(products, settings, materials, {
      mode: pricingMode,
      markupMode,
      markupPercent,
    });

    setCalculatedData(items);
    setIsCalculated(true);
    setListFilter('all');

    const summary = summarizePricingPreview(items);
    if (mode === 'cost') {
      showToast(
        `Υπολογίστηκε νέο κόστος για ${formatNumber(summary.total)} κωδικούς (Βάση: ${formatDecimal(settings.last_calc_silver_price, 2)}€/g).`,
        'info',
      );
    } else {
      const modeLabel =
        markupMode === 'formula'
          ? methodName
          : markupMode === 'adjust'
            ? `Αναπροσαρμογή ${formatNumber(markupPercent)}%`
            : `Στόχος ${formatNumber(markupPercent)}%`;
      showToast(
        `Υπολογίστηκαν τιμές (${modeLabel}) για ${formatNumber(summary.total)} κωδικούς. ${formatNumber(summary.willUpdate)} θα ενημερωθούν, ${formatNumber(summary.manualProtected)} προστατεύονται (χειροκίνητες).`,
        'info',
      );
      if (summary.willUpdate === 0 && summary.manualProtected === 0) {
        showToast('Όλες οι τιμές είναι ήδη ενημερωμένες.', 'info');
      }
    }
  };

  const commitItemUpdate = async (item: BulkPricingItem, newVal: number, clearManualFlag: boolean) => {
    const updates: Record<string, number | boolean> = {};
    if (mode === 'cost') {
      updates.active_price = newVal;
      if (!item.isVariant) updates.draft_price = newVal;
    } else {
      updates.selling_price = newVal;
      if (clearManualFlag) updates.selling_price_manual_override = false;
    }

    if (item.isVariant) {
      const { error } = await supabase
        .from('product_variants')
        .update(updates)
        .match({
          product_sku: item.masterSku,
          suffix: item.variantSuffix || '',
        });
      if (error) throw error;
    } else {
      const { error } = await protectOperation(async () => await supabase.from('products').update(updates).eq('sku', item.masterSku));
      if (error) throw error;
    }
  };

  const handleSingleUpdate = async (item: BulkPricingItem, options?: { forceManual?: boolean; applyFormula?: boolean }) => {
    if (!isPriceList) return;

    const product = products.find((p) => p.sku === item.masterSku);
    if (!product) return;

    if (item.isManualPrice && !options?.forceManual && !options?.applyFormula) {
      const yes = await confirm({
        title: 'Χειροκίνητη Τιμή',
        message: `Ο κωδικός ${item.sku} έχει χειροκίνητη τιμή. Θέλετε να την αντικαταστήσετε;`,
        confirmText: 'Ναι, Αντικατάσταση',
      });
      if (!yes) return;
    }

    setProcessingSingleId(item.id);

    try {
      let newVal = item.newPrice;
      let clearManualFlag = false;

      if (options?.applyFormula) {
        newVal = getSuggestedWholesalePriceForProduct(
          product,
          item.variantSuffix,
          settings,
          materials,
          products,
        );
        clearManualFlag = true;
      } else {
        const previewItem = buildBulkPricingPreview([product], settings, materials, {
          mode: pricingMode,
          markupMode,
          markupPercent,
        }).find((row) => row.id === item.id);

        if (previewItem) {
          newVal = previewItem.newPrice;
        }
        clearManualFlag = mode === 'selling';
      }

      if (Math.abs(newVal - item.currentPrice) < 0.01 && !options?.applyFormula) {
        const yes = await confirm({
          title: 'Καμία Αλλαγή',
          message: 'Η νέα τιμή είναι ίδια με την τρέχουσα. Θέλετε να την ενημερώσετε ούτως ή άλλως;',
          confirmText: 'Ναι, Ενημέρωση',
        });
        if (!yes) {
          setProcessingSingleId(null);
          return;
        }
      }

      await commitItemUpdate(item, newVal, clearManualFlag);
      await invalidateProductsAndCatalog(queryClient);
      showToast(`${item.sku}: Ενημερώθηκε σε ${formatCurrency(newVal)}`, 'success');
      setIsCalculated(false);
      setCalculatedData([]);
    } catch (error) {
      console.error(error);
      showToast('Σφάλμα ενημέρωσης.', 'error');
    } finally {
      setProcessingSingleId(null);
    }
  };

  const activeList = isCalculated ? calculatedData : flattenedInventory;
  const previewSummary = useMemo(
    () => (isCalculated ? summarizePricingPreview(calculatedData) : null),
    [isCalculated, calculatedData],
  );
  const manualProtectedItems = useMemo(
    () => (isCalculated ? calculatedData.filter((item) => item.status === 'manual_protected') : []),
    [isCalculated, calculatedData],
  );

  const filteredList = useMemo(() => {
    const filtered = filterPricingList(activeList, isCalculated ? listFilter : 'all', searchTerm);
    return sortPricingList(filtered, sortBy);
  }, [activeList, isCalculated, listFilter, searchTerm, sortBy]);

  // Virtualizer for the massive list
  const rowVirtualizer = useVirtualizer({
    count: filteredList.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 56, // Height of row
    overscan: 20
  });

  const commitPrices = async () => {
    if (!isPriceList) return;

    const updatesToApply = isCalculated
      ? getCommitCandidates(calculatedData, {
          mode: pricingMode,
          markupMode,
          forceApplyFormula,
          includeManualPrices,
        })
      : [];
    const count = updatesToApply.length;

    if (count === 0) {
      showToast('Δεν υπάρχουν αλλαγές προς ενημέρωση.', 'info');
      return;
    }

    const manualIncluded = updatesToApply.filter((item) => item.isManualPrice).length;
    const yes = await confirm({
      title: mode === 'cost' ? 'Ενημέρωση Κόστους' : 'Ενημέρωση Τιμών Χονδρικής',
      message:
        mode === 'cost'
          ? `Θα ενημερωθεί η Τιμή Κόστους για ${formatNumber(count)} κωδικούς.`
          : manualIncluded > 0
            ? `Θα αλλάξει η Τιμή Χονδρικής για ${formatNumber(count)} κωδικούς (συμπεριλαμβανομένων ${formatNumber(manualIncluded)} χειροκίνητων). Είστε σίγουροι;`
            : `Θα αλλάξει η Τιμή Χονδρικής για ${formatNumber(count)} κωδικούς. ${formatNumber(manualProtectedItems.length)} χειροκίνητοι κωδικοί θα παραμείνουν ως έχουν.`,
      confirmText: 'Ενημέρωση',
    });

    if (!yes) return;

    setIsCommitting(true);
    let successCount = 0;
    let failCount = 0;

    try {
      setProgress({ current: 0, total: count, failed: 0 });
      const BATCH_SIZE = 10;

      for (let i = 0; i < updatesToApply.length; i += BATCH_SIZE) {
        const batch = updatesToApply.slice(i, i + BATCH_SIZE);

        const promises = batch.map((item) =>
          commitItemUpdate(item, item.newPrice, mode === 'selling'),
        );

        const results = await Promise.allSettled(promises);

        results.forEach((res) => {
          if (res.status === 'fulfilled') successCount++;
          else {
            failCount++;
            console.error('Batch item failed:', res);
          }
        });

        setProgress({
          current: Math.min(i + BATCH_SIZE, count),
          total: count,
          failed: failCount,
        });

        await new Promise((resolve) => setTimeout(resolve, 100));
      }

      if (mode === 'cost') {
        await supabase
          .from('global_settings')
          .update({ last_calc_silver_price: settings.silver_price_gram })
          .eq('id', 1);
        await queryClient.invalidateQueries({ queryKey: ['settings'] });
      }

      await new Promise((resolve) => setTimeout(resolve, 500));
      await invalidateProductsAndCatalog(queryClient);

      setIsCalculated(false);
      setCalculatedData([]);
      setIncludeManualPrices(false);
      setProgress(null);

      if (failCount > 0) {
        showToast(`Ενημερώθηκαν ${formatNumber(successCount)}, απέτυχαν ${formatNumber(failCount)}.`, 'warning');
      } else {
        showToast(`Επιτυχής ενημέρωση ${formatNumber(successCount)} κωδικών!`, 'success');
      }
    } catch (err) {
      console.error(err);
      showToast('Κρίσιμο σφάλμα κατά την ενημέρωση.', 'error');
    } finally {
      setIsCommitting(false);
      setProgress(null);
    }
  };

  const pendingCommitCount = useMemo(() => {
    if (!isCalculated) return 0;
    return getCommitCandidates(calculatedData, {
      mode: pricingMode,
      markupMode,
      forceApplyFormula,
      includeManualPrices,
    }).length;
  }, [isCalculated, calculatedData, pricingMode, markupMode, forceApplyFormula, includeManualPrices]);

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
        
        // Smart Filter: Identify SKUs that have variants in this snapshot
        const skuHasVariantsInSnapshot = new Set<string>();
        items.forEach(i => {
            if (i.variant_suffix) skuHasVariantsInSnapshot.add(i.product_sku);
        });

        // Filter out "Ghost" masters (null suffix) if variants exist for that SKU
        const filteredItems = items.filter(i => {
            return i.variant_suffix !== null || !skuHasVariantsInSnapshot.has(i.product_sku);
        });

        const comparison: SnapshotComparisonItem[] = filteredItems.map(item => {
            let currentPrice = 0;
            const p = products.find(prod => prod.sku === item.product_sku);
            if (item.variant_suffix) {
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
          message: `Θέλετε να επαναφέρετε ΟΛΕΣ τις τιμές χονδρικής σε αυτές που ίσχυαν στις ${new Date(snap.created_at).toLocaleDateString('el-GR')};`,
          isDestructive: true,
          confirmText: 'Επαναφορά'
      });
      if (!yes) return;
      setIsCommitting(true);
      try {
          await api.revertToPriceSnapshot(snap.id);
          await invalidateProductsAndCatalog(queryClient);
          showToast("Οι τιμές επανήλθαν επιτυχώς!", "success");
      } catch (err) {
          showToast("Σφάλμα κατά την επαναφορά.", "error");
      } finally {
          setIsCommitting(false);
      }
  };

  const cancelPreview = () => {
    setIsCalculated(false);
    setCalculatedData([]);
    setForceApplyFormula(false);
    setIncludeManualPrices(false);
    setListFilter('all');
  };

  const silverChange = settings.silver_price_gram - settings.last_calc_silver_price;
  const silverChanged = Number.isFinite(silverChange) && Math.abs(silverChange) >= 0.0005;
  const priceName = mode === 'cost' ? 'Κόστος' : 'Χονδρική';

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
              { value: 'cost', label: 'Κόστος (ασήμι)', icon: RefreshCw },
              { value: 'selling', label: 'Χονδρική', icon: TrendingUp },
              { value: 'catalogue', label: 'Όλος ο κατάλογος', icon: BookOpen },
              { value: 'history', label: 'Ιστορικό', icon: History },
            ]}
          />
        )}
      />

      {mode === 'catalogue' && (
        <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto pb-4">
          <CatalogueRepricingPanel settings={settings} />
        </div>
      )}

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
                    {formatNumber(flattenedInventory.length)} <span className="text-sm font-medium text-slate-500">κωδικοί</span>
                  </p>
                  {manualPriceCount > 0 && (
                    <p className="mt-1 flex items-start gap-1 text-xs font-medium text-amber-800">
                      <Lock size={13} className="mt-px shrink-0" aria-hidden /> {formatNumber(manualPriceCount)} χειροκίνητες, προστατεύονται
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
                  <p className="min-w-0 flex-1 basis-40 text-xs text-slate-500">Δείτε πρώτα τις νέες τιμές. Τίποτα δεν αλλάζει πριν από την εφαρμογή.</p>
                  <Button variant="primary" icon={mode === 'cost' ? RefreshCw : TrendingUp} onClick={handleRecalculate}>
                    {mode === 'cost' ? 'Υπολογισμός κόστους' : 'Υπολογισμός τιμών'}
                  </Button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {mode === 'selling' && (
                    <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-700">
                      {markupMode === 'formula' && (
                        <label className="flex cursor-pointer items-center gap-2">
                          <input type="checkbox" checked={forceApplyFormula} onChange={e => setForceApplyFormula(e.target.checked)} className="h-4 w-4 accent-ink" />
                          Σε όλους τους κωδικούς
                        </label>
                      )}
                      <label className="flex cursor-pointer items-center gap-2">
                        <input type="checkbox" checked={includeManualPrices} onChange={e => setIncludeManualPrices(e.target.checked)} className="h-4 w-4 accent-ink" />
                        Και οι χειροκίνητες
                      </label>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                    {isCommitting && progress ? (
                      <div className="min-w-32 flex-1">
                        <ProgressBar value={(progress.current / progress.total) * 100} label="Πρόοδος ενημέρωσης" />
                        <p className="mt-1 text-xs tabular-nums text-slate-500">
                          {formatNumber(progress.current)} από {formatNumber(progress.total)}
                          {progress.failed > 0 && <span className="font-semibold text-red-700"> · {formatNumber(progress.failed)} απέτυχαν</span>}
                        </p>
                      </div>
                    ) : (
                      <p className="min-w-0 flex-1 basis-32 text-xs text-slate-600">
                        {pendingCommitCount > 0
                          ? <>Θα γραφτεί νέα τιμή σε <strong className="font-semibold text-slate-900">{formatCount(pendingCommitCount, 'κωδικό', 'κωδικούς')}</strong>.</>
                          : 'Καμία τιμή δεν χρειάζεται αλλαγή.'}
                      </p>
                    )}
                    <div className="flex items-center gap-1">
                      <Button variant="quiet" onClick={cancelPreview} disabled={isCommitting}>Ακύρωση</Button>
                      <Button variant="primary" onClick={commitPrices} disabled={isCommitting || pendingCommitCount === 0}>
                        {isCommitting ? <Spinner size={16} /> : <CheckCircle size={16} />}
                        {isCommitting
                          ? `${progress ? Math.round((progress.current / progress.total) * 100) : 0}%`
                          : `Εφαρμογή (${formatNumber(pendingCommitCount)})`}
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
                  <FilterChip active={listFilter === 'all'} onClick={() => setListFilter('all')} count={previewSummary.total}>Όλα</FilterChip>
                  <FilterChip active={listFilter === 'changes'} onClick={() => setListFilter('changes')} count={previewSummary.willUpdate} dot="bg-emerald-600">Με αλλαγές</FilterChip>
                  <FilterChip active={listFilter === 'manual'} onClick={() => setListFilter('manual')} count={previewSummary.manualProtected} dot="bg-amber-500">Χειροκίνητες</FilterChip>
                  <FilterChip active={listFilter === 'unchanged'} onClick={() => setListFilter('unchanged')} count={previewSummary.unchanged}>Χωρίς αλλαγές</FilterChip>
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
                  <option value="margin_asc">Μικρότερο περιθώριο</option>
                </select>
                <SearchField value={searchTerm} onChange={setSearchTerm} label="Αναζήτηση κωδικού" placeholder="Αναζήτηση…" className="w-52" />
              </div>
            </div>

            {isCalculated && manualProtectedItems.length > 0 && (
              <div className="shrink-0 border-b border-amber-200 bg-amber-50">
                <button
                  type="button"
                  aria-expanded={manualPanelOpen}
                  onClick={() => setManualPanelOpen((open) => !open)}
                  className="flex w-full items-center gap-2 px-4 py-2 text-left text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-100"
                >
                  <Lock size={14} aria-hidden />
                  <span className="flex-1">Προστατευόμενες χειροκίνητες τιμές ({formatNumber(manualProtectedItems.length)})</span>
                  {manualPanelOpen ? <ChevronUp size={16} aria-hidden /> : <ChevronDown size={16} aria-hidden />}
                </button>
                {manualPanelOpen && (
                  <ul className="custom-scrollbar max-h-40 divide-y divide-slate-100 overflow-y-auto border-t border-amber-200 bg-white">
                    {manualProtectedItems.map((item) => (
                      <li key={item.id} className="flex items-center gap-4 px-4 py-2">
                        <div className="min-w-0 flex-1 truncate text-xs text-slate-500">
                          <span className="mr-2 font-mono text-sm font-semibold text-slate-900">{item.sku}</span>{item.name}
                        </div>
                        <span className="shrink-0 text-sm tabular-nums text-slate-700">{formatCurrency(item.currentPrice)}</span>
                        <span className="w-32 shrink-0 text-right text-xs tabular-nums text-slate-500">
                          {item.suggestedPrice != null ? `Τύπος: ${formatCurrency(item.suggestedPrice)}` : ''}
                        </span>
                        <Button
                          size="sm"
                          onClick={() => handleSingleUpdate(item, { applyFormula: true })}
                          disabled={processingSingleId === item.id}
                          title={`Αντικατάσταση με την προτεινόμενη τιμή · ${methodName}`}
                        >
                          {processingSingleId === item.id ? <Spinner size={14} /> : <Wand2 size={14} />}
                          Τύπος
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <div className="custom-scrollbar min-h-0 flex-1 overflow-auto" ref={parentRef}>
              <div className={`${PRICE_GRID} sticky top-0 z-10 h-9 border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500`}>
                <div>Κωδικός</div>
                <div className="text-right">{mode === 'selling' ? 'Κόστος' : ''}</div>
                <div className="text-right">{isCalculated ? `${priceName} σήμερα` : priceName}</div>
                <div className="text-right">Νέα τιμή</div>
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
                            {item.isManualPrice && (
                              <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-amber-800">
                                <Lock size={12} aria-hidden /> Χειροκίνητη
                              </span>
                            )}
                          </div>
                          <div className="truncate text-xs text-slate-500">
                            {item.isVariant ? 'Παραλλαγή · ' : ''}{item.name !== item.category ? `${item.name} · ` : ''}{item.category}
                          </div>
                        </div>
                        <div className="text-right text-sm tabular-nums text-slate-500">{mode === 'selling' ? formatCurrency(item.costBasis) : ''}</div>
                        <div className="text-right text-sm tabular-nums text-slate-600">{formatCurrency(item.currentPrice)}</div>
                        <div className={`text-right text-sm tabular-nums ${item.hasChange ? 'font-semibold text-slate-900' : 'text-slate-500'}`}>
                          {isCalculated ? formatCurrency(item.newPrice) : '—'}
                        </div>
                        <div className="text-right text-xs tabular-nums">
                          {Math.abs(diff) > 0.01 && (
                            <div className={`flex items-center justify-end gap-1 text-sm font-semibold ${(diff > 0) === (mode === 'cost') ? 'text-red-700' : 'text-emerald-700'}`}>
                              {diff > 0 ? <ArrowUpRight size={14} aria-hidden /> : <ArrowDownRight size={14} aria-hidden />}
                              {diff > 0 ? '+' : '−'}{formatDecimal(Math.abs(diff), 2)}€
                              <span className="text-xs font-medium">({formatPriceChangePercent(item.currentPrice, item.newPrice)})</span>
                            </div>
                          )}
                          {isProtected && item.suggestedPrice != null && Math.abs(item.suggestedPrice - item.currentPrice) > 0.01 && (
                            <div className="font-medium text-amber-800">Τύπος: {formatCurrency(item.suggestedPrice)}</div>
                          )}
                        </div>
                        <div className="text-right text-sm tabular-nums">
                          {mode === 'selling' && (
                            <span className={margin < 30 ? 'font-semibold text-red-700' : 'text-slate-700'}>{formatDecimal(margin, 1)}%</span>
                          )}
                        </div>
                        <div className="flex items-center justify-end gap-0.5">
                          {item.isManualPrice && isCalculated && (
                            <IconButton
                              icon={isProcessing ? Spinner : Wand2}
                              label="Εφαρμογή τύπου"
                              size="sm"
                              onClick={() => handleSingleUpdate(item, { applyFormula: true })}
                              disabled={isProcessing}
                            />
                          )}
                          <IconButton
                            icon={isProcessing ? Spinner : RefreshCw}
                            label="Ενημέρωση μόνο αυτού του κωδικού"
                            size="sm"
                            onClick={() => handleSingleUpdate(item, { forceManual: true })}
                            disabled={isProcessing || (item.isManualPrice && !isCalculated)}
                          />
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
                              <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">{item.product_sku}{item.variant_suffix || ''}</td>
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
