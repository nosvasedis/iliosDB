import React, { useMemo, useState } from 'react';
import { CalendarClock, Camera, Check, FileText, Paperclip, Plus, Receipt, Trash2 } from 'lucide-react';
import type { GlobalSettings, Supplier } from '../../types';
import { useUI } from '../UIProvider';
import { useFinanceMutation } from '../../hooks/api/useFinance';
import { financeRepository } from '../../features/finance/repository';
import { categoryBreadcrumb, categoryColor, flattenTree, buildCategoryTree, inheritedCategoryValue, categoryIconKey } from '../../features/finance/categoryTree';
import { computeAmounts, recentCategoryIds } from '../../features/finance/expenseLedger';
import { addDays, formatEuro, roundMoney, toIsoDate } from '../../features/finance/financeMath';
import type { FinanceBilling, FinanceCategory, FinanceExpense, FinanceExpenseLine, FinancePaymentMethod, FinanceWorkspace } from '../../features/finance/types';
import { uploadFinanceAttachment } from '../../features/finance/attachments';
import CategoryEditorModal from './CategoryEditor';
import {
  AmountInput,
  amountToInput,
  BillingToggle,
  CategoryGlyph,
  Field,
  FinanceModal,
  GroupField,
  inputClass,
  parseAmount,
  PaymentMethodPicker,
  SaveButton,
  secondaryButton,
} from './financeUi';
import { Button, FilterChip, IconButton, SearchField, SegmentedControl } from '../ui/kit';

const VAT_OPTIONS = [0.24, 0.13, 0.06, 0];

interface Props {
  workspace: FinanceWorkspace;
  parties: Supplier[];
  settings?: GlobalSettings | null;
  initial?: Partial<FinanceExpense>;
  onClose: () => void;
}

export default function ExpenseEditor({ workspace, parties, settings, initial = {}, onClose }: Props) {
  const { showToast, confirm } = useUI();
  const isNew = !initial.id;
  const isExpected = initial.status === 'expected';
  const today = toIsoDate(new Date());

  const [categoryId, setCategoryId] = useState(initial.category_id || '');
  const [partyId, setPartyId] = useState(initial.party_id || '');
  const [billing, setBilling] = useState<FinanceBilling>(initial.billing || 'T');
  const [vatRate, setVatRate] = useState(initial.vat_rate ?? (initial.billing === 'X' ? 0 : 0.24));
  const [grossInput, setGrossInput] = useState(amountToInput(initial.amount_gross));
  const [useLines, setUseLines] = useState((initial.lines || []).length > 0);
  const [lines, setLines] = useState<FinanceExpenseLine[]>(initial.lines?.length ? initial.lines : [{ label: '', qty: 1, unit_price: 0 }]);
  const [date, setDate] = useState(initial.expense_date || today);
  const [dueDate, setDueDate] = useState(initial.due_date || '');
  const [docRef, setDocRef] = useState(initial.doc_ref || '');
  const [description, setDescription] = useState(initial.description || '');
  const [notes, setNotes] = useState(initial.notes || '');
  const [paidNow, setPaidNow] = useState(false);
  const [method, setMethod] = useState<FinancePaymentMethod>(initial.payment_method || 'cash');
  const [attachmentKey, setAttachmentKey] = useState(initial.attachment_key || '');
  const [uploading, setUploading] = useState(false);
  const [categorySearch, setCategorySearch] = useState('');
  const [pickingCategory, setPickingCategory] = useState(!initial.category_id);
  const [creatingCategory, setCreatingCategory] = useState<Partial<FinanceCategory> | null>(null);

  const flat = useMemo(() => flattenTree(buildCategoryTree(workspace.categories)), [workspace.categories]);
  const recent = useMemo(() => recentCategoryIds(workspace.expenses).filter((id) => flat.some((node) => node.category.id === id)), [workspace.expenses, flat]);
  const partyById = useMemo(() => new Map(parties.map((party) => [party.id, party])), [parties]);
  const linkKind = inheritedCategoryValue(categoryId, workspace.categories, 'link_kind');

  const searchResults = useMemo(() => {
    const term = categorySearch.trim().toLocaleLowerCase('el');
    return flat.filter((node) => !term || categoryBreadcrumb(node.category.id, workspace.categories).toLocaleLowerCase('el').includes(term));
  }, [categorySearch, flat, workspace.categories]);

  const linesTotal = roundMoney(lines.reduce((sum, line) => sum + line.qty * line.unit_price, 0));
  const effectiveVat = billing === 'X' ? 0 : vatRate;
  const amounts = useLines
    ? computeAmounts({ net: linesTotal, vatRate: effectiveVat })
    : computeAmounts({ gross: parseAmount(grossInput), vatRate: effectiveVat });

  /** Category drives party and Χ/Τ defaults; the party's own preference wins. */
  const chooseCategory = (id: string) => {
    setCategoryId(id);
    setPickingCategory(false);
    const defaultParty = inheritedCategoryValue(id, workspace.categories, 'default_party_id');
    const nextPartyId = partyId || defaultParty || '';
    if (!partyId && defaultParty) setPartyId(defaultParty);
    const party = nextPartyId ? partyById.get(nextPartyId) : undefined;
    const defaultBilling = party?.default_billing || inheritedCategoryValue(id, workspace.categories, 'default_billing');
    if (isNew && defaultBilling) chooseBilling(defaultBilling);
    const kind = inheritedCategoryValue(id, workspace.categories, 'link_kind');
    if (isNew && kind === 'metal' && !useLines) {
      setUseLines(true);
      setLines([{ label: 'Ασήμι 925', qty: 0, unit: 'g', unit_price: settings?.silver_price_gram || 0 }]);
    }
  };

  const chooseParty = (id: string) => {
    setPartyId(id);
    const party = partyById.get(id);
    if (isNew && party?.default_billing) chooseBilling(party.default_billing);
    if (isNew && !categoryId && party?.default_category_id) chooseCategory(party.default_category_id);
    if (party?.payment_terms_days && !dueDate) setDueDate(addDays(date, party.payment_terms_days));
  };

  const chooseBilling = (value: FinanceBilling) => {
    setBilling(value);
    if (value === 'X') setVatRate(0);
    else if (vatRate === 0) setVatRate(0.24);
  };

  const save = useFinanceMutation(async () => {
    const expense = await financeRepository.saveExpense({
      ...(initial.id ? { id: initial.id } : {}),
      category_id: categoryId,
      party_id: partyId || null,
      expense_date: date,
      due_date: dueDate || null,
      description: description.trim() || null,
      doc_ref: docRef.trim() || null,
      notes: notes.trim() || null,
      lines: useLines ? lines.filter((line) => line.label.trim() || line.unit_price) : [],
      amount_net: amounts.net,
      vat_rate: effectiveVat,
      vat_amount: amounts.vat,
      amount_gross: amounts.gross,
      billing,
      payment_method: method,
      attachment_key: attachmentKey || null,
      // Saving an expected bill confirms it with the real amount.
      status: 'unpaid',
      source_kind: initial.source_kind || 'manual',
      source_id: initial.source_id ?? null,
      recurring_id: initial.recurring_id ?? null,
    });
    if (paidNow && amounts.gross > 0) {
      await financeRepository.savePayment({
        expense_id: expense.id,
        party_id: partyId || null,
        amount: roundMoney(amounts.gross - (initial.paid_amount || 0)),
        paid_at: date,
        method,
        billing,
      });
    }
    return expense;
  });

  const remove = useFinanceMutation(async () => financeRepository.deleteExpense(initial.id!));

  const submit = async () => {
    if (!categoryId) { showToast('Επιλέξτε κατηγορία.', 'error'); setPickingCategory(true); return; }
    if (amounts.gross <= 0) { showToast('Συμπληρώστε ποσό.', 'error'); return; }
    try {
      await save.mutateAsync(undefined);
      showToast(isExpected ? 'Ο λογαριασμός επιβεβαιώθηκε.' : isNew ? 'Το έξοδο καταχωρίστηκε.' : 'Το έξοδο ενημερώθηκε.', 'success');
      onClose();
    } catch (error) {
      showToast((error as Error).message, 'error');
    }
  };

  const handleDelete = async () => {
    const ok = await confirm({ title: 'Διαγραφή εξόδου', message: 'Θα διαγραφούν και οι πληρωμές που συνδέονται με αυτό.', confirmText: 'Διαγραφή', isDestructive: true });
    if (!ok) return;
    try {
      await remove.mutateAsync(undefined);
      showToast('Το έξοδο διαγράφηκε.', 'success');
      onClose();
    } catch (error) {
      showToast((error as Error).message, 'error');
    }
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      setAttachmentKey(await uploadFinanceAttachment(file));
      showToast('Το παραστατικό επισυνάφθηκε.', 'success');
    } catch (error) {
      showToast((error as Error).message, 'error');
    } finally {
      setUploading(false);
    }
  };

  const updateLine = (index: number, patch: Partial<FinanceExpenseLine>) =>
    setLines((previous) => previous.map((line, position) => (position === index ? { ...line, ...patch } : line)));

  const color = categoryColor(categoryId, workspace.categories);
  const selected = workspace.categories.find((category) => category.id === categoryId);
  const busy = save.isPending || remove.isPending;

  return (
    <FinanceModal
      icon={Receipt}
      eyebrow={isExpected ? 'Αναμενόμενος λογαριασμός' : isNew ? 'Γρήγορη καταχώριση' : 'Επεξεργασία εξόδου'}
      title={selected ? categoryBreadcrumb(categoryId, workspace.categories) : 'Νέο έξοδο'}
      onClose={onClose}
      busy={busy}
      size="lg"
      footer={(
        <>
          {!isNew && <Button variant="danger-quiet" icon={Trash2} className="mr-auto" disabled={busy} onClick={handleDelete}>Διαγραφή</Button>}
          <div className="mr-2 text-right">
            <div className="text-xs text-slate-500">Σύνολο</div>
            <div className="text-xl font-semibold tabular-nums text-slate-900">{formatEuro(amounts.gross)}</div>
          </div>
          <SaveButton busy={save.isPending} onClick={submit}><Check size={16} /> {isExpected ? 'Επιβεβαίωση' : 'Αποθήκευση'}</SaveButton>
        </>
      )}
    >
      <div className="grid gap-x-8 gap-y-5 md:grid-cols-[1.1fr_1fr]">
        <div className="space-y-4">
          <GroupField label="Κατηγορία">
            {!pickingCategory && selected ? (
              <button type="button" onClick={() => setPickingCategory(true)} className="flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 text-left transition-colors hover:border-slate-300 hover:bg-slate-50">
                <CategoryGlyph icon={categoryIconKey(categoryId, workspace.categories)} color={color} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-slate-900">{selected.name}</span>
                  <span className="block truncate text-xs text-slate-500">{categoryBreadcrumb(categoryId, workspace.categories)}</span>
                </span>
                <span className="text-xs font-semibold text-slate-600">Αλλαγή</span>
              </button>
            ) : (
              <div className="space-y-3 rounded-xl border border-slate-200 p-3">
                {recent.length > 0 && !categorySearch && (
                  <div className="flex flex-wrap gap-1.5">
                    {recent.map((id) => {
                      const category = workspace.categories.find((row) => row.id === id)!;
                      return (
                        <button key={id} type="button" onClick={() => chooseCategory(id)} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50">
                          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: categoryColor(id, workspace.categories) }} aria-hidden />
                          {category.name}
                        </button>
                      );
                    })}
                  </div>
                )}
                <SearchField autoFocus value={categorySearch} onChange={setCategorySearch} label="Αναζήτηση κατηγορίας" placeholder="Αναζήτηση κατηγορίας…" />
                <div className="max-h-56 space-y-0.5 overflow-y-auto pr-1 custom-scrollbar">
                  {searchResults.map((node) => (
                    <div key={node.category.id} className={`group flex items-center rounded-lg transition-colors ${node.category.id === categoryId ? 'bg-laurel-50' : 'hover:bg-slate-50'}`}>
                      <button
                        type="button"
                        onClick={() => chooseCategory(node.category.id)}
                        className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left text-sm"
                        style={{ paddingLeft: categorySearch ? 8 : 8 + node.depth * 18 }}
                      >
                        <CategoryGlyph icon={categoryIconKey(node.category.id, workspace.categories)} color={categoryColor(node.category.id, workspace.categories)} size="sm" />
                        <span className={`truncate ${node.depth === 0 ? 'font-semibold text-slate-900' : 'text-slate-700'}`}>
                          {categorySearch ? categoryBreadcrumb(node.category.id, workspace.categories) : node.category.name}
                        </span>
                      </button>
                      <button
                        type="button"
                        title={`Νέα υποκατηγορία μέσα στην «${node.category.name}»`}
                        onClick={() => setCreatingCategory({ parent_id: node.category.id })}
                        aria-label={`Νέα υποκατηγορία μέσα στην «${node.category.name}»`}
                        className="mr-1 rounded-md p-1 text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-900 sm:opacity-0 sm:focus-visible:opacity-100 sm:group-hover:opacity-100"
                      >
                        <Plus size={13} />
                      </button>
                    </div>
                  ))}
                  {searchResults.length === 0 && (
                    <p className="px-2 py-3 text-center text-sm text-slate-500">Δεν υπάρχει «{categorySearch}».</p>
                  )}
                </div>
                <Button size="sm" icon={Plus} className="w-full" onClick={() => setCreatingCategory({ parent_id: null, name: categorySearch.trim() || undefined })}>
                  <span className="truncate">{categorySearch.trim() ? `Νέα κατηγορία «${categorySearch.trim()}»` : 'Νέα κατηγορία'}</span>
                </Button>
              </div>
            )}
          </GroupField>

          <div className="grid gap-3 lg:grid-cols-2">
            <Field label="Προμηθευτής / Συνεργάτης">
              <select value={partyId} onChange={(event) => chooseParty(event.target.value)} className={inputClass}>
                <option value="">— Χωρίς —</option>
                {parties.filter((party) => party.is_active !== false || party.id === partyId).map((party) => (
                  <option key={party.id} value={party.id}>{party.name}</option>
                ))}
              </select>
            </Field>
            <GroupField label="Παραστατικό">
              <BillingToggle value={billing} onChange={chooseBilling} />
            </GroupField>
          </div>

          <div className="grid gap-3 sm:grid-cols-3 md:grid-cols-2 lg:grid-cols-3">
            <Field label="Ημερομηνία"><input type="date" value={date} onChange={(event) => setDate(event.target.value)} className={inputClass} /></Field>
            <Field label="Λήξη πληρωμής"><input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} className={inputClass} /></Field>
            <Field label="Αρ. παραστατικού"><input value={docRef} onChange={(event) => setDocRef(event.target.value)} placeholder="π.χ. ΤΔΑ 1542" className={inputClass} /></Field>
          </div>
          <Field label="Περιγραφή">
            <input value={description} onChange={(event) => setDescription(event.target.value)} placeholder={selected?.name || 'π.χ. Λογαριασμός Σεπτεμβρίου'} className={inputClass} />
          </Field>
        </div>

        <div className="space-y-5">
          <div role="group" aria-label="Ποσό">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-600">Ποσό</span>
              <SegmentedControl
                size="sm"
                label="Τρόπος καταχώρισης ποσού"
                value={useLines ? 'lines' : 'total'}
                onChange={(value) => setUseLines(value === 'lines')}
                options={[{ value: 'total', label: 'Σύνολο' }, { value: 'lines', label: 'Γραμμές' }]}
              />
            </div>
            {useLines ? (
              <div className="space-y-2">
                {lines.map((line, index) => (
                  <div key={index} className="grid grid-cols-[1fr_4.5rem_5.5rem_auto] items-center gap-1.5">
                    <input value={line.label} onChange={(event) => updateLine(index, { label: event.target.value })} placeholder="Είδος" className={inputClass} />
                    <input inputMode="decimal" value={line.qty ? String(line.qty).replace('.', ',') : ''} onChange={(event) => updateLine(index, { qty: parseAmount(event.target.value) })} placeholder={line.unit || 'Ποσ.'} className={`${inputClass} text-right tabular-nums`} />
                    <input inputMode="decimal" value={line.unit_price ? String(line.unit_price).replace('.', ',') : ''} onChange={(event) => updateLine(index, { unit_price: parseAmount(event.target.value) })} placeholder="€/μον." className={`${inputClass} text-right tabular-nums`} />
                    <IconButton icon={Trash2} label="Αφαίρεση γραμμής" size="sm" danger onClick={() => setLines((previous) => previous.filter((_, position) => position !== index))} />
                  </div>
                ))}
                <div className="flex items-center justify-between">
                  <Button variant="quiet" size="sm" icon={Plus} onClick={() => setLines((previous) => [...previous, { label: '', qty: 1, unit_price: 0 }])}>Γραμμή</Button>
                  <span className="text-sm font-medium tabular-nums text-slate-700">Καθαρό {formatEuro(linesTotal)}</span>
                </div>
                {linkKind === 'metal' && settings?.silver_price_gram ? (
                  <p className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">
                    Τιμή ασημιού στις ρυθμίσεις: <b className="text-slate-800">{formatEuro(settings.silver_price_gram)}/g</b>
                    {lines[0]?.unit_price && Math.abs(lines[0].unit_price - settings.silver_price_gram) / settings.silver_price_gram > 0.03
                      ? <span className="ml-1 font-semibold text-amber-700">· διαφέρει {Math.round(((lines[0].unit_price - settings.silver_price_gram) / settings.silver_price_gram) * 100)}%</span>
                      : null}
                  </p>
                ) : null}
              </div>
            ) : (
              <AmountInput value={grossInput} onChange={setGrossInput} autoFocus={!!initial.category_id} large />
            )}
            {billing === 'T' && (
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-xs font-semibold text-slate-600">ΦΠΑ</span>
                {VAT_OPTIONS.map((rate) => (
                  <FilterChip key={rate} active={vatRate === rate} onClick={() => setVatRate(rate)}>{Math.round(rate * 100)}%</FilterChip>
                ))}
                <span className="ml-auto text-xs tabular-nums text-slate-600">Καθ. {formatEuro(amounts.net)} · ΦΠΑ {formatEuro(amounts.vat)}</span>
              </div>
            )}
          </div>

          <div className="border-t border-slate-100 pt-4">
            <label className="flex cursor-pointer items-center gap-3">
              <input type="checkbox" checked={paidNow} onChange={(event) => setPaidNow(event.target.checked)} className="h-5 w-5 accent-ink" />
              <span className="flex-1">
                <span className="block text-sm font-semibold text-slate-900"> Πληρώθηκε τώρα</span>
                <span className="text-xs text-slate-500">{initial.paid_amount ? `Έχουν ήδη πληρωθεί ${formatEuro(initial.paid_amount)}` : 'Καταχωρίζει και την πληρωμή'}</span>
              </span>
            </label>
            {paidNow && (
              <div className="mt-3"><PaymentMethodPicker value={method} onChange={setMethod} /></div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
            <label className={`${secondaryButton} cursor-pointer focus-within:ring-3 focus-within:ring-laurel-500/30`}>
              <Camera size={15} /> {uploading ? 'Ανέβασμα…' : attachmentKey ? 'Αλλαγή φωτογραφίας' : 'Φωτογραφία απόδειξης'}
              <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(event) => handleFile(event.target.files?.[0])} />
            </label>
            {attachmentKey ? <span className="flex items-center gap-1 text-xs font-semibold text-emerald-700"><Paperclip size={13} /> Επισυνάφθηκε</span> : <span className="text-xs text-slate-500">Προαιρετικό</span>}
          </div>

          <Field label="Σημειώσεις">
            <textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={2} className={inputClass} />
          </Field>
          {isExpected && (
            <p className="flex items-center gap-2 rounded-xl bg-sky-50 px-3 py-2.5 text-sm text-sky-900">
              <CalendarClock size={16} className="shrink-0" aria-hidden /> Εκτίμηση από επαναλαμβανόμενο έξοδο. Συμπληρώστε το πραγματικό ποσό και επιβεβαιώστε.
            </p>
          )}
          {initial.source_kind && initial.source_kind !== 'manual' && !isExpected && (
            <p className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2.5 text-xs text-slate-600">
              <FileText size={16} className="shrink-0" aria-hidden /> Δημιουργήθηκε αυτόματα ({initial.source_kind === 'supplier_order' ? 'εντολή αγοράς' : initial.source_kind === 'worker_statement' ? 'εκκαθάριση συνεργάτη' : initial.source_kind === 'commission' ? 'προμήθεια πλασιέ' : 'επαναλαμβανόμενο'}).
            </p>
          )}
        </div>
      </div>
      {creatingCategory && (
        <CategoryEditorModal
          workspace={workspace}
          parties={parties}
          initial={creatingCategory}
          onClose={() => setCreatingCategory(null)}
          onSaved={(saved) => {
            setCreatingCategory(null);
            setCategorySearch('');
            chooseCategory(saved.id);
          }}
        />
      )}
    </FinanceModal>
  );
}
