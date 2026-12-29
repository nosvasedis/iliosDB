import Spinner from './ui/Spinner';
import { formatNumber } from '../utils/numberFormat';
import React, { useState } from 'react';
import { ChevronDown, Download, RefreshCw } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import type { GlobalSettings } from '../types';
import { useUI } from './UIProvider';
import { getPricingCatalogSnapshot, applyCatalogueRepricing } from '../lib/pricingRecalculation';
import { buildCatalogueRepricing, type PricingCatalogSnapshot } from '../utils/catalogRepricing';
import { formatPriceChangePercent } from '../utils/bulkPricingPreview';
import { getWholesaleMethod, getWholesaleMethodLabel, pricingRulesMatch, validatePricingRules } from '../utils/pricingRules';
import { formatCurrency, formatDecimal } from '../utils/pricingEngine';
import { invalidateProductsAndCatalog } from '../lib/queryInvalidation';
import { downloadBlob } from '../utils/exportUtils';
import { WholesaleLockMark } from './ProductDetails/WholesaleLocks';
import { Button, Panel, TABLE_HEAD, TABLE_NUMBER, TABLE_ROW } from './ui/kit';

export default function CatalogueRepricingPanel({ settings }: { settings: GlobalSettings }) {
  const { showToast, confirm } = useUI();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [replaceManualSelling, setReplaceManualSelling] = useState(false);
  const [preview, setPreview] = useState<{ snapshot: PricingCatalogSnapshot; plan: ReturnType<typeof buildCatalogueRepricing> } | null>(null);
  const policyMatches = (snapshot: PricingCatalogSnapshot) =>
    !validatePricingRules(settings.pricing_rules || {}) &&
    pricingRulesMatch(settings.pricing_rules, snapshot.settings.pricing_rules) &&
    getWholesaleMethod(settings) === getWholesaleMethod(snapshot.settings) &&
    settings.silver_price_gram === Number(snapshot.settings.silver_price_gram);
  const methodLabel = getWholesaleMethodLabel(getWholesaleMethod(settings));
  const loadPreview = async () => {
    setBusy(true); setPreview(null);
    try {
      const snapshot = await getPricingCatalogSnapshot();
      if (!policyMatches(snapshot)) throw new Error('Αποθηκεύστε πρώτα τις αλλαγές στις ρυθμίσεις.');
      setPreview({ snapshot, plan: buildCatalogueRepricing(snapshot, { replaceManualSelling }) });
    } catch (error: any) { showToast(error.message, 'error'); }
    finally { setBusy(false); }
  };
  const apply = async () => {
    if (!preview || !policyMatches(preview.snapshot)) { showToast('Αποθηκεύστε τις ρυθμίσεις και δημιουργήστε νέα προεπισκόπηση.', 'info'); return; }
    const { snapshot, plan } = preview;
    const manualMessage = replaceManualSelling ? `${formatNumber(plan.manualCount)} σημειωμένες χειροκίνητες τιμές θα αντικατασταθούν και θα επιστρέψουν σε αυτόματο υπολογισμό.` : `${formatNumber(plan.manualCount)} χειροκίνητες τιμές χονδρικής προστατεύονται.`;
    const yes = await confirm({ title: 'Ενημέρωση όλων των τιμών καταλόγου', message: `Σενάριο «${methodLabel}», ασήμι ${formatDecimal(settings.silver_price_gram, 3)} €/g. Θα εφαρμοστούν οι αλλαγές της προεπισκόπησης για ${formatNumber(plan.masterCount)} βασικούς κωδικούς και ${formatNumber(plan.variantCount)} παραλλαγές. ${manualMessage} Οι κλειδωμένες χονδρικές διατηρούνται. Θα κρατηθεί αντίγραφο των προηγούμενων τιμών στη βάση.`, confirmText: 'Εφαρμογή νέων τιμών' });
    if (!yes) return;
    setBusy(true);
    try {
      const result = await applyCatalogueRepricing(snapshot, plan.rows, replaceManualSelling);
      await invalidateProductsAndCatalog(queryClient);
      showToast(`Επαληθεύτηκαν ${formatNumber(result.masters)} βασικοί κωδικοί και ${formatNumber(result.variants)} παραλλαγές. Αντίγραφο #${formatNumber(result.run_id)}.`, 'success');
    } catch (error: any) { showToast(error.message, 'error'); }
    finally { setBusy(false); setPreview(null); }
  };
  return (
    <Panel title="Ενημέρωση τιμών σε όλο τον κατάλογο">
      <div className="space-y-4">
        <p className="text-sm text-slate-700">Ενεργό σενάριο: <strong className="font-semibold text-slate-900">{methodLabel}</strong> · Ασήμι: <strong className="font-semibold tabular-nums text-slate-900">{formatDecimal(settings.silver_price_gram, 3)} €/g</strong></p>
        <p className="text-sm leading-relaxed text-slate-600">Προεπισκόπηση με τις αποθηκευμένες ρυθμίσεις για βασικούς κωδικούς και όλες τις παραλλαγές. Οι χειροκίνητες τιμές χονδρικής διατηρούνται, εκτός αν επιλέξετε αντικατάσταση παρακάτω. Διατηρούνται πάντα οι κλειδωμένες χονδρικές και τα χειροκίνητα εργατικά. Τα εξαρτήματα STX ενημερώνονται ως προς το κόστος τους. Οι κωδικοί υπηρεσιών εξαιρούνται.</p>
        <label className="flex items-start gap-2 text-sm text-slate-700"><input type="checkbox" disabled={busy} checked={replaceManualSelling} onChange={event => { setReplaceManualSelling(event.target.checked); setPreview(null); }} className="mt-0.5 h-4 w-4 shrink-0 accent-ink" /><span>Αντικατάσταση και των χειροκίνητων τιμών χονδρικής με το ενεργό σενάριο. Οι τιμές αυτές θα επιστρέψουν σε αυτόματο υπολογισμό.</span></label>
        <Button variant={preview ? 'secondary' : 'primary'} disabled={busy} onClick={loadPreview}>{busy ? <Spinner size={16} /> : <RefreshCw size={16} />} Προεπισκόπηση νέων τιμών</Button>
        {preview && (
          <div className="space-y-3">
            {(preview.plan.manualCodes.length > 0 || preview.plan.lockedCodes.length > 0) && (
              <div className="divide-y divide-slate-100 border-y border-slate-200 text-sm">
                {preview.plan.manualCodes.length > 0 && <details className="group py-2.5">
                  <summary className="flex cursor-pointer list-none items-center gap-2 text-slate-700 hover:text-slate-900">
                    <span className="font-semibold">Χειροκίνητες χονδρικές</span>
                    <span className="tabular-nums text-slate-500">{formatNumber(preview.plan.manualCodes.length)}</span>
                    <span className="ml-auto text-xs text-slate-500">{replaceManualSelling ? 'Θα υπολογιστούν ξανά' : 'Μένουν ίδιες'}</span>
                    <ChevronDown size={16} className="shrink-0 text-slate-400 transition-transform group-open:rotate-180" aria-hidden />
                  </summary>
                  <p className="custom-scrollbar mt-2 max-h-28 overflow-auto font-mono text-xs leading-relaxed text-slate-600">{preview.plan.manualCodes.join(' · ')}</p>
                </details>}
                {preview.plan.lockedCodes.length > 0 && <details className="group py-2.5">
                  <summary className="flex cursor-pointer list-none items-center gap-2 text-slate-700 hover:text-slate-900">
                    <span className="font-semibold">Κλειδωμένες χονδρικές</span>
                    <span className="tabular-nums text-slate-500">{formatNumber(preview.plan.lockedCodes.length)}</span>
                    <span className="ml-auto text-xs text-slate-500">Μένουν πάντα ίδιες</span>
                    <ChevronDown size={16} className="shrink-0 text-slate-400 transition-transform group-open:rotate-180" aria-hidden />
                  </summary>
                  <p className="custom-scrollbar mt-2 max-h-28 overflow-auto font-mono text-xs leading-relaxed text-slate-600">{preview.plan.lockedCodes.join(' · ')}</p>
                </details>}
              </div>
            )}
            <p className="text-sm text-slate-600">Αλλαγές: {formatNumber(preview.plan.masterCount)} βασικοί κωδικοί · {formatNumber(preview.plan.variantCount)} παραλλαγές. Εξαιρούμενες υπηρεσίες: {formatNumber(preview.plan.serviceCount)}.</p>
            <div className="max-h-[55vh] overflow-auto border-y border-slate-200">
              <table className="w-full min-w-3xl text-left text-sm"><thead className={`sticky top-0 ${TABLE_HEAD}`}><tr><th className="px-3 py-2.5">Κωδικός</th><th className="px-3 py-2.5 text-right">Κόστος</th><th className="px-3 py-2.5 text-right">Αποθηκευμένη χονδρική</th><th className="px-3 py-2.5 text-right">Προτεινόμενη χονδρική</th><th className="px-3 py-2.5 text-right">Διαφορά €</th><th className="px-3 py-2.5 text-right">Διαφορά %</th></tr></thead><tbody>
                {preview.plan.rows.slice(0, 200).map(row => {
                  const { storedSelling } = row;
                  const suggestedSelling = row.locked || (row.manualSelling && !replaceManualSelling) ? null : row.suggestedSelling;
                  const diff = suggestedSelling === null ? null : suggestedSelling - (storedSelling ?? 0);
                  return (
                    <tr key={JSON.stringify([row.sku, row.suffix])} className={TABLE_ROW}>
                      <td className="px-3 py-2.5 font-mono font-semibold text-slate-900">{row.sku}{row.suffix === null ? ' (βασικός)' : row.suffix === '' ? ' (λουστρέ)' : row.suffix}</td>
                      <td className={`px-3 py-2.5 ${TABLE_NUMBER}`}>{row.values.active_price !== undefined && <span className="mr-1.5 text-xs text-slate-500">{formatCurrency(row.before.active_price)} →</span>}{formatCurrency(row.cost)}</td>
                      <td className={`px-3 py-2.5 ${TABLE_NUMBER}`}>{storedSelling === null ? '—' : formatCurrency(storedSelling)}</td>
                      <td className={`px-3 py-2.5 ${TABLE_NUMBER}`}>{row.locked ? <WholesaleLockMark lock="variant" className="text-xs" /> : suggestedSelling === null ? '—' : formatCurrency(suggestedSelling)}{!row.locked && row.manualSelling && <span className="block text-xs text-amber-800">{replaceManualSelling ? 'Αντικαθιστά χειροκίνητη' : 'Χειροκίνητη, διατηρείται'}</span>}</td>
                      <td className={`px-3 py-2.5 ${TABLE_NUMBER}`}>{diff === null ? '—' : `${diff > 0 ? '+' : diff < 0 ? '−' : ''}${formatCurrency(Math.abs(diff))}`}</td>
                      <td className={`px-3 py-2.5 ${TABLE_NUMBER}`}>{suggestedSelling === null ? '—' : formatPriceChangePercent(storedSelling, suggestedSelling)}</td>
                    </tr>
                  );
                })}
              </tbody></table>
            </div>
            {preview.plan.rows.length > 200 && <p className="text-xs text-slate-500">Εμφανίζονται οι πρώτες 200 αλλαγές. Το αρχείο περιλαμβάνει όλες τις εγγραφές.</p>}
            <div className="flex flex-wrap justify-end gap-2">
              <Button icon={Download} disabled={busy} onClick={() => downloadBlob(new Blob([JSON.stringify(preview, null, 2)], { type: 'application/json' }), `ilios-pricing-preview-${new Date().toISOString().slice(0, 10)}.json`)}>Λήψη προεπισκόπησης</Button>
              <Button variant="primary" disabled={busy || preview.plan.rows.length === 0 || !policyMatches(preview.snapshot)} onClick={apply}>Εφαρμογή αλλαγών προεπισκόπησης</Button>
            </div>
          </div>
        )}
      </div>
    </Panel>
  );
}
