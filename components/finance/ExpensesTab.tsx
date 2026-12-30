import React, { useMemo, useState } from 'react';
import { ChevronRight, FolderPlus, Paperclip, Pencil, Plus, Repeat } from 'lucide-react';
import type { Material, Product, Supplier } from '../../types';
import { formatCount } from '../../utils/numberFormat';
import BookedResourceQuantitiesPanel from './BookedResourceQuantitiesPanel';
import {
  buildCategoryTree,
  categoryBreadcrumb,
  categoryColor,
  descendantIds,
  categoryIconKey,
  categoryLevelLabel,
  type FinanceCategoryNode,
} from '../../features/finance/categoryTree';
import type { ExpensePeriodSummary, OpenExpense } from '../../features/finance/expenseLedger';
import { addDays, formatEuro, inPeriod } from '../../features/finance/financeMath';
import { searchText } from '../../features/finance/expenseSuggestions';
import { FREQUENCY_LABELS, FREQUENCY_MONTHS, occurrences } from '../../features/finance/recurring';
import type { FinanceBilling, FinanceCategory, FinanceExpense, FinancePeriod, FinanceWorkspace } from '../../features/finance/types';
import CategoryManager from './CategoryManager';
import CategoryEditorModal from './CategoryEditor';
import type { OpenFinanceWindow } from './FinanceWindows';
import { billTarget } from './PaymentModal';
import AttachmentViewer from './AttachmentViewer';
import { Button, IconButton, SearchField, SegmentedControl, StatusPill, TABLE_HEAD, TABLE_ROW, type Tone } from '../ui/kit';
import { BillingBadge, CategoryGlyph, EmptyNote, ProgressBar, SectionCard, formatDay } from './financeUi';

type StatusFilter = 'all' | 'open' | 'paid';
export type ExpensesView = 'list' | 'regular';

const STATUS_FILTERS: Array<{ value: StatusFilter; label: string }> = [
  { value: 'all', label: 'Όλα' },
  { value: 'open', label: 'Απλήρωτα' },
  { value: 'paid', label: 'Πληρωμένα' },
];

const STATUS_META: Record<FinanceExpense['status'], { label: string; tone: Tone }> = {
  unpaid: { label: 'Απλήρωτο', tone: 'warning' },
  partial: { label: 'Πληρώθηκε ένα μέρος', tone: 'warning' },
  paid: { label: 'Πληρωμένο', tone: 'success' },
  expected: { label: 'Έρχεται', tone: 'info' },
};

export default function ExpensesTab({ workspace, summary, parties, view, onViewChange, openBills, onOpen, today, period, billingFilter, materials, products }: {
  materials: Material[];
  products: Product[];
  workspace: FinanceWorkspace;
  summary: ExpensePeriodSummary;
  parties: Supplier[];
  view: ExpensesView;
  onViewChange: (view: ExpensesView) => void;
  /** What is really left to pay per expense. */
  openBills: Map<string, OpenExpense>;
  onOpen: OpenFinanceWindow;
  today: string;
  period: FinancePeriod;
  billingFilter: FinanceBilling | 'all';
}) {
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [status, setStatus] = useState<StatusFilter>('all');
  const [search, setSearch] = useState('');
  const edit = (initial: Partial<FinanceExpense>) => onOpen({ kind: 'expense', initial });
  const [managingCategories, setManagingCategories] = useState(false);
  const [categoryEditing, setCategoryEditing] = useState<Partial<FinanceCategory> | null>(null);
  const [viewingAttachment, setViewingAttachment] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  const tree = useMemo(() => buildCategoryTree(workspace.categories), [workspace.categories]);
  const partyById = useMemo(() => new Map(parties.map((party) => [party.id, party])), [parties]);
  const scope = useMemo(() => (selectedCategory ? descendantIds(selectedCategory, workspace.categories) : null), [selectedCategory, workspace.categories]);
  const expected = workspace.expenses.filter((expense) => expense.status === 'expected').sort((a, b) => a.expense_date.localeCompare(b.expense_date));

  const term = searchText(search);
  const rows = useMemo(() => {
    return workspace.expenses
      .filter((expense) => {
        if (scope && !scope.has(expense.category_id)) return false;
        if (billingFilter !== 'all' && expense.billing !== billingFilter) return false;
        if (status === 'open') { if (!openBills.has(expense.id)) return false; }
        else if (status === 'paid') { if (expense.status !== 'paid' || !inPeriod(expense.expense_date, period)) return false; }
        else if (!inPeriod(expense.expense_date, period) || expense.status === 'expected') return false;
        if (!term) return true;
        const haystack = searchText([
          expense.description, expense.doc_ref, expense.notes,
          partyById.get(expense.party_id || '')?.name,
          categoryBreadcrumb(expense.category_id, workspace.categories),
        ].join(' '));
        return haystack.includes(term);
      })
      .sort((a, b) => b.expense_date.localeCompare(a.expense_date));
  }, [workspace.expenses, workspace.categories, scope, billingFilter, status, period, search, partyById, openBills]);

  const amountOf = (expense: FinanceExpense) => (status === 'open' ? openBills.get(expense.id)?.open || 0 : expense.amount_gross);
  const rowsTotal = rows.reduce((sum, expense) => sum + amountOf(expense), 0);
  const active = workspace.recurring.filter((template) => template.is_active);
  const monthly = active.reduce((sum, template) => sum + template.estimated_amount / FREQUENCY_MONTHS[template.frequency], 0);
  const nextDate = (template: (typeof active)[number]) => occurrences(template, today, addDays(today, 400))[0];
  const openCount = workspace.expenses.filter((expense) => openBills.has(expense.id) && (billingFilter === 'all' || expense.billing === billingFilter)).length;

  const renderNode = (node: FinanceCategoryNode): React.ReactNode => {
    const { category } = node;
    const total = summary.byCategory.get(category.id) || 0;
    const color = categoryColor(category.id, workspace.categories);
    const isSelected = selectedCategory === category.id;
    const isCollapsed = collapsed.has(category.id);
    const budget = (category.monthly_budget || 0) * Math.max(1, summary.byMonth.length);
    return (
      <div key={category.id}>
        <div className={`group flex items-center gap-1 rounded-lg pr-1 transition-colors ${isSelected ? 'bg-laurel-50' : 'hover:bg-slate-50'}`} style={{ paddingLeft: 4 + node.depth * 16 }}>
          <button
            type="button"
            onClick={() => setCollapsed((previous) => { const next = new Set(previous); if (next.has(category.id)) next.delete(category.id); else next.add(category.id); return next; })}
            className={`rounded-sm p-0.5 text-slate-500 ${node.children.length ? '' : 'invisible'}`}
            aria-label={isCollapsed ? 'Άνοιγμα' : 'Κλείσιμο'}
            aria-expanded={!isCollapsed}
          >
            <ChevronRight size={14} className={`transition-transform ${isCollapsed ? '' : 'rotate-90'}`} />
          </button>
          <button type="button" aria-pressed={isSelected} onClick={() => setSelectedCategory(isSelected ? null : category.id)} className="flex min-w-0 flex-1 items-center gap-2 py-1.5 text-left">
            <CategoryGlyph icon={categoryIconKey(category.id, workspace.categories)} color={color} size="sm" />
            <span className="min-w-0 flex-1">
              <span className={`block truncate text-sm ${isSelected || node.depth === 0 ? 'font-semibold text-slate-900' : 'text-slate-700'}`}>{category.name}</span>
              {budget > 0 && <span className="mt-1 block"><ProgressBar ratio={total / budget} /></span>}
            </span>
            <span className={`text-xs tabular-nums ${total > 0 ? 'font-semibold text-slate-900' : 'text-slate-400'}`}>{formatEuro(total, 0)}</span>
          </button>
          {/* Always visible on touch screens; on desktop they appear on hover or when selected. */}
          <div className={`flex shrink-0 items-center transition-opacity sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100 ${isSelected ? 'sm:opacity-100' : ''}`}>
            <button
              type="button"
              title={`Νέα ${categoryLevelLabel(node.depth + 1).toLocaleLowerCase('el')} μέσα στην «${category.name}»`}
              onClick={() => setCategoryEditing({ parent_id: category.id })}
              className="rounded-md p-1 text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-900"
            >
              <Plus size={14} />
            </button>
            <button
              type="button"
              title="Επεξεργασία: όνομα, εικονίδιο, χρώμα"
              onClick={() => setCategoryEditing(category)}
              className="rounded-md p-1 text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-900"
            >
              <Pencil size={13} />
            </button>
          </div>
        </div>
        {!isCollapsed && node.children.map(renderNode)}
      </div>
    );
  };

  const expectedCard = expected.length > 0 ? (
          <SectionCard title="Λογαριασμοί που περιμένουμε" subtitle="Μόλις έρθει ο λογαριασμός, γράψτε το ποσό του" bodyClassName="border-t border-slate-100">
            <ul className="max-h-64 overflow-y-auto custom-scrollbar">
              {expected.map((expense) => (
                <li key={expense.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-slate-100 px-5 py-2.5 text-sm last:border-b-0">
                  <span className="min-w-0 flex-1 basis-40">
                    <span className="block truncate font-medium text-slate-900">{expense.description}</span>
                    <span className={`block text-xs ${expense.expense_date <= today ? 'text-amber-700' : 'text-slate-500'}`}>{expense.expense_date <= today ? `μάλλον ήρθε, ${formatDay(expense.expense_date)}` : formatDay(expense.expense_date)}</span>
                  </span>
                  <span className="tabular-nums text-slate-600">~{formatEuro(expense.amount_gross, 0)}</span>
                  <Button size="sm" onClick={() => edit(expense)}>Γράψτε το ποσό</Button>
                </li>
              ))}
            </ul>
          </SectionCard>
  ) : null;

  return (
    <div className="space-y-5">
    <SegmentedControl<ExpensesView>
      label="Τι θέλετε να δείτε"
      value={view}
      onChange={onViewChange}
      options={[{ value: 'list', label: 'Τι ξοδέψαμε' }, { value: 'regular', label: 'Τακτικοί λογαριασμοί', count: active.length || undefined }]}
    />
    {view === 'list' ? (
    <div className="grid gap-5 lg:grid-cols-[17rem_minmax(0,1fr)] xl:grid-cols-[21rem_minmax(0,1fr)]">
      <SectionCard
        title="Σε τι ξοδεύουμε"
        actions={<Button variant="quiet" size="sm" onClick={() => setManagingCategories(true)}>Αλλαγές</Button>}
        bodyClassName="border-t border-slate-100 p-2"
        className="self-start lg:sticky lg:top-0 [&>header]:flex-nowrap"
      >
        <button
          type="button"
          aria-pressed={!selectedCategory}
          onClick={() => setSelectedCategory(null)}
          className={`mb-1 flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm font-semibold text-slate-900 transition-colors ${!selectedCategory ? 'bg-laurel-50' : 'hover:bg-slate-50'}`}
        >
          Όλα τα έξοδα <span className="text-xs tabular-nums">{formatEuro(summary.total, 0)}</span>
        </button>
        <div className="max-h-[60vh] space-y-0.5 overflow-y-auto pr-1 custom-scrollbar">{tree.map(renderNode)}</div>
        <button type="button" onClick={() => setCategoryEditing({ parent_id: null })} className="mt-1 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900">
          <FolderPlus size={16} aria-hidden /> Νέα κατηγορία
        </button>
        <div className="mt-2 grid grid-cols-2 gap-2 border-t border-slate-100 px-3 py-2 text-xs text-slate-500">
          <div>Σταθερά <div className="text-sm font-semibold tabular-nums text-slate-900">{formatEuro(summary.fixed, 0)}</div></div>
          <div>Που αλλάζουν <div className="text-sm font-semibold tabular-nums text-slate-900">{formatEuro(summary.variable, 0)}</div></div>
        </div>
      </SectionCard>

      <div className="min-w-0 space-y-5">
        {expected.some((expense) => expense.expense_date <= today) ? expectedCard : null}
        <SectionCard
          title={selectedCategory ? categoryBreadcrumb(selectedCategory, workspace.categories) : 'Τα έξοδά μας'}
          subtitle={rows.length > 0 ? formatCount(rows.length, 'έξοδο', 'έξοδα') : undefined}
          actions={selectedCategory ? <Button icon={Plus} onClick={() => edit({ category_id: selectedCategory })}>Νέο έξοδο εδώ</Button> : null}
          bodyClassName="p-0"
        >
          <div className="flex flex-wrap items-center gap-2 px-5 pb-4">
            <SegmentedControl<StatusFilter> value={status} options={STATUS_FILTERS.map((option) => (option.value === 'open' ? { ...option, count: openCount || undefined } : option))} onChange={setStatus} label="Κατάσταση" />
            <SearchField value={search} onChange={setSearch} label="Αναζήτηση εξόδων" placeholder="Αναζήτηση…" className="min-w-44 flex-1" />
          </div>
          {rows.length === 0 ? (
            <div className="border-t border-slate-100"><EmptyNote
              title={term ? `Δεν βρέθηκε «${search.trim()}»` : status === 'open' ? 'Δεν υπάρχει κάτι απλήρωτο' : 'Δεν γράψαμε έξοδα σε αυτό το διάστημα'}
              detail={term || status === 'open' ? undefined : 'Τρία βήματα: τι ήταν, πόσο, και αν πληρώθηκε.'}
              action={term || status === 'open' ? null : <Button icon={Plus} className="mt-2" onClick={() => edit(selectedCategory ? { category_id: selectedCategory } : {})}>Γράψτε ένα έξοδο</Button>}
            /></div>
          ) : (
            <div className="overflow-x-auto border-t border-slate-200">
              <table className="w-full min-w-2xl text-sm">
                <thead>
                  <tr className={TABLE_HEAD}>
                    <th className="py-2 pl-5 pr-3">Ημερομηνία</th>
                    <th className="px-3 py-2">Περιγραφή</th>
                    <th className="px-3 py-2">Τ/Χ</th>
                    <th className="px-3 py-2">Κατάσταση</th>
                    <th className="px-3 py-2 text-right">{status === 'open' ? 'Μένουν' : 'Ποσό'}</th>
                    <th className="py-2 pl-1 pr-5"><span className="sr-only">Ενέργειες</span></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((expense) => {
                    const category = workspace.categories.find((row) => row.id === expense.category_id);
                    const bill = openBills.get(expense.id);
                    const party = partyById.get(expense.party_id || '');
                    return (
                      <tr key={expense.id} onClick={() => edit(expense)} className={`${TABLE_ROW} cursor-pointer`}>
                        <td className="whitespace-nowrap py-2.5 pl-5 pr-3 tabular-nums text-slate-500">{formatDay(expense.expense_date)}</td>
                        <td className="w-full max-w-0 px-3 py-2.5">
                          <div className="flex items-center gap-3">
                            <CategoryGlyph icon={categoryIconKey(expense.category_id, workspace.categories)} color={categoryColor(expense.category_id, workspace.categories)} size="sm" />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <button type="button" onClick={(event) => { event.stopPropagation(); edit(expense); }} className="truncate text-left font-medium text-slate-900">
                                  {expense.description || category?.name || 'Έξοδο'}
                                </button>
                                {expense.attachment_key && (
                                  <IconButton icon={Paperclip} size="sm" label="Δείτε το παραστατικό" className="-my-1.5" onClick={(event) => { event.stopPropagation(); setViewingAttachment(expense.attachment_key!); }} />
                                )}
                              </div>
                              <div className="truncate text-xs text-slate-500">
                                {categoryBreadcrumb(expense.category_id, workspace.categories)}{party ? ` · ${party.name}` : ''}{expense.doc_ref ? ` · ${expense.doc_ref}` : ''}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-2.5"><BillingBadge billing={expense.billing} compact /></td>
                        <td className="px-3 py-2.5">{expense.status !== 'paid' && !bill ? <StatusPill tone="success">Από προκαταβολή</StatusPill> : <StatusPill tone={STATUS_META[expense.status].tone}>{STATUS_META[expense.status].label}</StatusPill>}
                          {bill && bill.dueDate < today ? <span className="mt-0.5 block text-xs text-amber-700">έληξε {formatDay(bill.dueDate)}</span> : null}</td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums text-slate-900">{formatEuro(amountOf(expense))}</td>
                        <td className="py-1.5 pl-1 pr-5 text-right">{bill ? <Button size="sm" onClick={(event) => { event.stopPropagation(); onOpen({ kind: 'payment', target: billTarget(bill, party) }); }}>Πληρωμή</Button> : null}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t border-slate-400 bg-slate-50 font-semibold text-slate-900">
                    <td colSpan={4} className="py-2.5 pl-5 pr-3">Σύνολο</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">{formatEuro(rowsTotal)}</td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </SectionCard>

        {!rows.some((expense) => expense.lines.length > 0) ? null : <BookedResourceQuantitiesPanel expenses={rows} categories={workspace.categories} materials={materials} products={products} periodLabel={status === 'open' ? 'Από όσα έξοδα βλέπετε πιο πάνω, όλες οι ημερομηνίες' : 'Από όσα έξοδα βλέπετε πιο πάνω'} />}
      </div>
    </div>
    ) : (
      <>
        {expectedCard}
        <SectionCard
          title="Τακτικοί λογαριασμοί"
          subtitle={active.length > 0 ? `Μας κοστίζουν περίπου ${formatEuro(monthly, 0)} τον μήνα. Σας τους θυμίζουμε λίγες μέρες πριν.` : 'Ρεύμα, τηλέφωνο, ενοίκιο: σας τα θυμίζουμε λίγες μέρες πριν'}
          actions={<Button icon={Plus} onClick={() => onOpen({ kind: 'recurring' })}>Νέος τακτικός</Button>}
          bodyClassName="border-t border-slate-100"
        >
          {workspace.recurring.length === 0 ? (
            <EmptyNote icon={Repeat} title="Δεν έχουμε βάλει κάποιον ακόμη" detail="Για παράδειγμα, ΔΕΗ κάθε 2 μήνες ή κινητό κάθε μήνα." />
          ) : [...workspace.recurring].sort((a, b) => Number(b.is_active) - Number(a.is_active) || (nextDate(a) || '9').localeCompare(nextDate(b) || '9')).map((template) => {
            const category = workspace.categories.find((row) => row.id === template.category_id);
            const next = nextDate(template);
            return (
              <button key={template.id} type="button" onClick={() => onOpen({ kind: 'recurring', initial: template })} className={`flex w-full items-center gap-3 border-b border-slate-100 px-5 py-3 text-left transition-colors last:border-b-0 hover:bg-slate-50 ${template.is_active ? '' : 'opacity-60'}`}>
                <CategoryGlyph icon={categoryIconKey(template.category_id, workspace.categories)} color={categoryColor(template.category_id, workspace.categories)} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-slate-900">{template.description || category?.name}</span>
                  <span className="block text-xs text-slate-500">{FREQUENCY_LABELS[template.frequency]}{!template.is_active ? ' · δεν τον θυμίζουμε' : next ? ` · επόμενος ${formatDay(next)}` : ''}</span>
                </span>
                <BillingBadge billing={template.billing} compact />
                <span className="w-24 text-right text-sm font-semibold tabular-nums text-slate-900">~{formatEuro(template.estimated_amount, 0)}</span>
                <ChevronRight size={16} className="shrink-0 text-slate-400" aria-hidden />
              </button>
            );
          })}
        </SectionCard>
      </>
    )}

      {managingCategories && <CategoryManager workspace={workspace} parties={parties} onClose={() => setManagingCategories(false)} />}
      {categoryEditing && (
        <CategoryEditorModal
          workspace={workspace}
          parties={parties}
          initial={categoryEditing}
          onClose={() => setCategoryEditing(null)}
          onSaved={(saved) => {
            // A brand-new category opens straight in the list so its first expense is one tap away.
            if (!categoryEditing.id) setSelectedCategory(saved.id);
            setCategoryEditing(null);
          }}
        />
      )}
      {viewingAttachment && <AttachmentViewer attachmentKey={viewingAttachment} onClose={() => setViewingAttachment(null)} />}
    </div>
  );
}
