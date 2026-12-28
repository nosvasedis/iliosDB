import React, { useMemo, useState } from 'react';
import { AlertTriangle, Check, Plus, Trash2 } from 'lucide-react';
import { ProductionStage, type Material, type Product, type ProductionBatch, type Supplier } from '../../types';
import { useUI } from '../UIProvider';
import { useFinanceMutation } from '../../hooks/api/useFinance';
import { financeRepository } from '../../features/finance/repository';
import { buildCategoryTree, flattenTree } from '../../features/finance/categoryTree';
import { addDays, formatEuro, roundMoney, toIsoDate } from '../../features/finance/financeMath';
import { BILLABLE_STAGES, recalcLine, stageLabel, suggestStatement } from '../../features/finance/workerStatements';
import type { FinanceBilling, FinanceStatementLine, FinanceWorkspace } from '../../features/finance/types';
import { Button, IconButton, TABLE_HEAD } from '../ui/kit';
import { BillingToggle, EmptyNote, Field, GroupField, inputClass, parseAmount, SaveButton, TD, TH, formatDay } from './financeUi';

const STAGE_ORDER: string[] = [
  ProductionStage.AwaitingDelivery, ProductionStage.Waxing, ProductionStage.Casting, ProductionStage.Setting,
  ProductionStage.Polishing, ProductionStage.Assembly, ProductionStage.Labeling, ProductionStage.Ready,
];

/** Batches that have reached a stage (and need it) but have no partner assigned for it yet. */
function candidateBatches(batches: readonly ProductionBatch[], stage: string, assigned: ReadonlySet<string>, since: string): ProductionBatch[] {
  const stageIndex = STAGE_ORDER.indexOf(stage);
  return batches.filter((batch) => {
    if (assigned.has(`${batch.id}:${stage}`)) return false;
    if ((batch.updated_at || batch.created_at).slice(0, 10) < since) return false;
    if (stage === ProductionStage.Setting && !batch.requires_setting) return false;
    if (stage === ProductionStage.Assembly && !batch.requires_assembly) return false;
    const current = STAGE_ORDER.indexOf(batch.current_stage);
    if (stageIndex < 0) return true;
    return current >= stageIndex && !(current === stageIndex && stage === ProductionStage.Polishing && batch.pending_dispatch);
  });
}

/** Εκκαθάριση συνεργάτη: pick work from Παραγωγή, price it with the rate card, confirm into an expense. */
export default function StatementBuilder({ party, workspace, products, materials, batches }: {
  party: Supplier;
  workspace: FinanceWorkspace;
  products: Product[];
  materials: Material[];
  batches: ProductionBatch[];
}) {
  const { showToast } = useUI();
  const cards = workspace.rateCards.filter((card) => card.party_id === party.id);
  const partyAssignments = workspace.assignments.filter((assignment) => assignment.party_id === party.id && !assignment.statement_id);
  const defaultStage = cards.find((card) => card.match?.stage)?.match.stage || 'Setting';
  const [stage, setStage] = useState(defaultStage);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [overrides, setOverrides] = useState<Record<number, Partial<FinanceStatementLine>>>({});
  const [billing, setBilling] = useState<FinanceBilling>(party.default_billing || 'X');
  const flat = useMemo(() => flattenTree(buildCategoryTree(workspace.categories)), [workspace.categories]);
  const workerCategories = flat.filter((node) => node.category.link_kind === 'worker');
  const stageName = stageLabel(stage);
  const guessCategory = party.default_category_id
    || workerCategories.find((node) => node.category.name.localeCompare(stageName, 'el', { sensitivity: 'base' }) === 0)?.category.id
    || workerCategories[0]?.category.id || '';
  const [categoryId, setCategoryId] = useState(guessCategory);

  const assignedKeys = useMemo(() => new Set(workspace.assignments.map((assignment) => `${assignment.batch_id}:${assignment.stage}`)), [workspace.assignments]);
  const candidates = useMemo(() => candidateBatches(batches, stage, assignedKeys, addDays(toIsoDate(new Date()), -120)), [batches, stage, assignedKeys]);

  const suggestion = useMemo(() => suggestStatement({ assignments: partyAssignments, rateCards: cards, products, materials, batches }), [partyAssignments, cards, products, materials, batches]);
  const lines = suggestion.lines.map((line, index) => recalcLine({ ...line, ...overrides[index] }));
  const total = roundMoney(lines.reduce((sum, line) => sum + line.amount, 0));

  const assign = useFinanceMutation(() => financeRepository.saveAssignments(
    candidates.filter((batch) => picked.has(batch.id)).map((batch) => ({
      batch_id: batch.id, stage, party_id: party.id, sku: batch.sku, variant_suffix: batch.variant_suffix || null, quantity: batch.quantity, statement_id: null, notes: null,
    })),
  ));
  const unassign = useFinanceMutation((id: string) => financeRepository.deleteAssignment(id));
  const confirmStatement = useFinanceMutation(async () => {
    const dates = partyAssignments.map((assignment) => assignment.assigned_at.slice(0, 10)).sort();
    const statement = await financeRepository.saveStatement({
      party_id: party.id,
      period_from: dates[0] || null,
      period_to: dates[dates.length - 1] || null,
      status: 'draft',
      lines,
      total,
    });
    return financeRepository.confirmStatement(statement.id, categoryId, billing, toIsoDate(new Date()));
  });

  const addPicked = async () => {
    try {
      await assign.mutateAsync(undefined);
      setPicked(new Set());
      showToast('Οι παρτίδες χρεώθηκαν στον συνεργάτη.', 'success');
    } catch (error) {
      showToast((error as Error).message, 'error');
    }
  };

  const confirm = async () => {
    if (!categoryId) { showToast('Επιλέξτε κατηγορία εξόδου.', 'error'); return; }
    if (lines.length === 0) { showToast('Διαλέξτε πρώτα τι δουλειά έκανε.', 'error'); return; }
    try {
      await confirmStatement.mutateAsync(undefined);
      setOverrides({});
      showToast(`Γράψαμε ${formatEuro(total)} στα έξοδα.`, 'success');
    } catch (error) {
      showToast((error as Error).message, 'error');
    }
  };

  return (
    <div className="space-y-6">
      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-semibold text-slate-900">1. Τι δουλειά έκανε</h4>
          <select aria-label="Στάδιο" value={stage} onChange={(event) => { setStage(event.target.value); setPicked(new Set()); }} className={`${inputClass} w-auto!`}>
            {BILLABLE_STAGES.filter((entry) => STAGE_ORDER.includes(entry.stage)).map((entry) => <option key={entry.stage} value={entry.stage}>{entry.label}</option>)}
          </select>
        </div>
        {candidates.length === 0 ? (
          <p className="text-sm text-slate-500">Δεν υπάρχει δουλειά στο «{stageName}» χωρίς συνεργάτη, τους τελευταίους 4 μήνες.</p>
        ) : (
          <>
            <div className="max-h-64 overflow-y-auto rounded-xl border border-slate-200 custom-scrollbar">
              {candidates.map((batch) => (
                <label key={batch.id} className="flex cursor-pointer items-center gap-3 border-b border-slate-100 px-3 py-2 transition-colors last:border-b-0 hover:bg-slate-50">
                  <input type="checkbox" checked={picked.has(batch.id)} onChange={() => setPicked((previous) => { const next = new Set(previous); if (next.has(batch.id)) next.delete(batch.id); else next.add(batch.id); return next; })} className="h-4 w-4 accent-ink" />
                  <span className="min-w-0 flex-1 truncate font-mono text-sm font-medium text-slate-900">{batch.sku}{batch.variant_suffix || ''}</span>
                  <span className="text-xs tabular-nums text-slate-500">{batch.quantity} τεμ. · {formatDay(batch.updated_at || batch.created_at)}</span>
                </label>
              ))}
            </div>
            <div className="mt-2 flex items-center gap-2">
              <Button variant="quiet" size="sm" onClick={() => setPicked(new Set(candidates.map((batch) => batch.id)))}>Όλες</Button>
              <Button icon={Plus} disabled={picked.size === 0 || assign.isPending} onClick={addPicked} className="ml-auto max-w-full"><span className="truncate">Χρέωση {picked.size || ''} στον {party.name}</span></Button>
            </div>
          </>
        )}
      </section>

      <section>
        <h4 className="mb-3 text-sm font-semibold text-slate-900">2. Τι του χρωστάμε για αυτή</h4>
        {lines.length === 0 && suggestion.unmatched.length === 0 ? (
          <EmptyNote title="Δεν υπάρχει κάτι για χρέωση" detail="Διαλέξτε πιο πάνω τις παρτίδες που δούλεψε." />
        ) : (
          <>
            {suggestion.unmatched.length > 0 && (
              <ul className="mb-3 rounded-xl border border-amber-200 bg-amber-50 py-1">
                {suggestion.unmatched.map(({ assignment, reason }) => (
                  <li key={assignment.id} className="flex items-center gap-2 px-3 py-1 text-sm">
                    <AlertTriangle size={16} className="shrink-0 text-amber-700" aria-hidden />
                    <span className="flex-1 text-amber-900"><span className="font-mono font-medium">{assignment.sku}{assignment.variant_suffix || ''}</span> · {assignment.quantity} τεμ. — {reason}</span>
                    <IconButton icon={Trash2} label="Αφαίρεση" size="sm" danger onClick={() => unassign.mutateAsync(assignment.id).catch((error) => showToast(error.message, 'error'))} />
                  </li>
                ))}
              </ul>
            )}
            {lines.length > 0 && (
              <div className="-mx-5 overflow-x-auto">
                <table className="w-full min-w-xl text-sm">
                  <thead>
                    <tr className={`border-t ${TABLE_HEAD}`}>
                      <th className={TH}>Εργασία</th>
                      <th className={`${TH} text-right`}>Μονάδες</th>
                      <th className={`${TH} text-right`}>Τιμή</th>
                      <th className={`${TH} text-right`}>Ποσό</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((line, index) => (
                      <tr key={`${line.assignment_id}-${line.rate_card_id}-${index}`} className="border-b border-slate-100">
                        <td className={`w-full max-w-0 ${TD}`}><span className="block truncate text-slate-800" title={line.label}>{line.label}</span></td>
                        <td className={TD}><input aria-label="Μονάδες" inputMode="decimal" value={String(line.units).replace('.', ',')} onChange={(event) => setOverrides((previous) => ({ ...previous, [index]: { ...previous[index], units: parseAmount(event.target.value) } }))} className={`${inputClass} w-20! text-right tabular-nums`} /></td>
                        <td className={TD}><input aria-label="Τιμή" inputMode="decimal" value={String(line.rate).replace('.', ',')} onChange={(event) => setOverrides((previous) => ({ ...previous, [index]: { ...previous[index], rate: parseAmount(event.target.value) } }))} className={`${inputClass} w-24! text-right tabular-nums`} /></td>
                        <td className={`${TD} whitespace-nowrap text-right font-semibold tabular-nums text-slate-900`}>{formatEuro(line.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-y border-b-slate-200 border-t-slate-400 bg-slate-50 font-semibold text-slate-900">
                      <td colSpan={3} className={TD}>Σύνολο</td>
                      <td className={`${TD} whitespace-nowrap text-right tabular-nums`}>{formatEuro(total)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </>
        )}
      </section>

      {lines.length > 0 && (
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Κατηγορία εξόδου" className="min-w-56 flex-1">
            <select value={categoryId} onChange={(event) => setCategoryId(event.target.value)} className={inputClass}>
              <option value="">— Επιλογή —</option>
              {flat.map((node) => <option key={node.category.id} value={node.category.id}>{'  '.repeat(node.depth)}{node.category.name}</option>)}
            </select>
          </Field>
          <GroupField label="Παραστατικό"><BillingToggle value={billing} onChange={setBilling} /></GroupField>
          <SaveButton busy={confirmStatement.isPending} onClick={confirm}><Check size={16} /> Γράψτε {formatEuro(total)} στα έξοδα</SaveButton>
        </div>
      )}
    </div>
  );
}
