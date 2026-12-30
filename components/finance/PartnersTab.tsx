import React, { useMemo, useState } from 'react';
import { Check, Handshake, Plus, Wallet } from 'lucide-react';
import type { Material, Product, ProductionBatch, Supplier } from '../../types';
import { formatCount } from '../../utils/numberFormat';
import { useUI } from '../UIProvider';
import { useFinanceMutation } from '../../hooks/api/useFinance';
import { financeRepository } from '../../features/finance/repository';
import { searchText } from '../../features/finance/expenseSuggestions';
import { newCommissionSourceId, type SellerCommission } from '../../features/finance/commissions';
import { buildPartyStatement, type OpenExpense, type PartyBalance } from '../../features/finance/expenseLedger';
import { formatEuro, roundMoney, toIsoDate } from '../../features/finance/financeMath';
import type { FinanceBilling, FinancePartyKind, FinanceWorkspace } from '../../features/finance/types';
import type { OpenFinanceWindow } from './FinanceWindows';
import { billTarget, partyTarget } from './PaymentModal';
import RateCardEditor from './RateCardEditor';
import StatementBuilder from './StatementBuilder';
import BookedResourceQuantitiesPanel from './BookedResourceQuantitiesPanel';
import { BalanceFigures, PartyStatementTable } from './PartyStatement';
import { useRowIds } from './steps';
import { SupplierAvatar } from '../suppliers/SupplierCard';
import { Button, FilterChip, SearchField, SegmentedControl, TABLE_HEAD, TABLE_ROW } from '../ui/kit';
import {
  AmountInput,
  amountToInput,
  BillingToggle,
  EmptyNote,
  Field,
  FinanceModal,
  GroupField,
  inputClass,
  parseAmount,
  PARTY_KIND_META,
  SaveButton,
  SectionCard,
  TD,
  TH,
  formatDay,
} from './financeUi';

type DetailView = 'statement' | 'rates' | 'settlement';
/** Where the page should open when a step of «Τι μένει να κάνετε» sends us here. */
export interface PartnersFocus { partyId?: string; view?: DetailView; section?: 'partners' | 'sellers' }

export default function PartnersTab({ workspace, parties, partyBalances, commissions, products, materials, batches, billsWithoutParty, focus, onOpen }: {
  workspace: FinanceWorkspace;
  parties: Supplier[];
  partyBalances: PartyBalance[];
  commissions: SellerCommission[];
  products: Product[];
  materials: Material[];
  batches: ProductionBatch[];
  billsWithoutParty: OpenExpense[];
  focus?: PartnersFocus | null;
  onOpen: OpenFinanceWindow;
}) {
  const [kind, setKind] = useState<FinancePartyKind | 'all' | 'owed'>(() => (partyBalances.some((balance) => balance.balance > 0.01) || workspace.assignments.some((assignment) => !assignment.statement_id) ? 'owed' : 'all'));
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(focus?.partyId || null);
  const [view, setView] = useState<DetailView>(focus?.view || 'statement');
  const [section, setSection] = useState<'partners' | 'sellers'>(focus?.section || 'partners');
  const [payingCommission, setPayingCommission] = useState<SellerCommission | null>(null);

  const balanceById = useMemo(() => new Map(partyBalances.map((balance) => [balance.partyId, balance])), [partyBalances]);
  const unbilledByParty = useMemo(() => {
    const counts = new Map<string, number>();
    workspace.assignments.filter((assignment) => !assignment.statement_id).forEach((assignment) => counts.set(assignment.party_id, (counts.get(assignment.party_id) || 0) + 1));
    return counts;
  }, [workspace.assignments]);

  const list = useMemo(() => {
    const term = searchText(search);
    return parties
      .filter((party) => {
        const balance = balanceById.get(party.id);
        if (kind === 'owed' && !((balance?.balance || 0) > 0.01 || unbilledByParty.has(party.id))) return false;
        if (kind !== 'all' && kind !== 'owed' && (party.kind || 'supplier') !== kind) return false;
        return !term || searchText(party.name).includes(term);
      })
      .sort((a, b) => (balanceById.get(b.id)?.balance || 0) - (balanceById.get(a.id)?.balance || 0) || a.name.localeCompare(b.name, 'el'));
  }, [parties, balanceById, unbilledByParty, kind, search]);

  const selected = parties.find((party) => party.id === selectedId) || list[0];
  const selectedBalance: PartyBalance | undefined = selected ? (balanceById.get(selected.id) || { partyId: selected.id, party: selected, billed: 0, paid: 0, balance: 0, credit: 0, open: [], overdue: 0 }) : undefined;
  const statement = useMemo(() => (selected ? buildPartyStatement(selected.id, workspace.expenses, workspace.expensePayments, workspace.categories) : []), [selected, workspace]);
  const totalOwed = partyBalances.reduce((sum, balance) => sum + Math.max(0, balance.balance), 0) + billsWithoutParty.reduce((sum, row) => sum + row.open, 0);
  const today = toIsoDate(new Date());
  const { showToast, confirm } = useUI();
  const deletePayment = useFinanceMutation((id: string) => financeRepository.deletePayment(id));
  const removePayment = async (id: string) => {
    const ok = await confirm({ title: 'Διαγραφή πληρωμής', message: 'Το ποσό θα φαίνεται ξανά απλήρωτο.', confirmText: 'Διαγραφή', isDestructive: true });
    if (ok) await deletePayment.mutateAsync(id).catch((error) => showToast(error.message, 'error'));
  };
  const isWorker = (selected?.kind || 'supplier') === 'worker';

  return (
    <div className="space-y-5">
      {commissions.length > 0 ? (
        <SegmentedControl<'partners' | 'sellers'>
          label="Ποιους πληρώνουμε"
          value={section}
          onChange={setSection}
          options={[{ value: 'partners', label: 'Συνεργάτες & προμηθευτές' }, { value: 'sellers', label: 'Προμήθειες πλασιέ', count: commissions.filter((row) => row.owed > 0.01).length || undefined }]}
        />
      ) : null}
      {section === 'partners' || commissions.length === 0 ? (
      <div className="grid gap-5 lg:grid-cols-[18rem_minmax(0,1fr)] xl:grid-cols-[21rem_minmax(0,1fr)]">
        <SectionCard title="Με ποιους δουλεύουμε" subtitle={totalOwed > 0.01 ? `Χρωστάμε συνολικά ${formatEuro(totalOwed, 0)}` : 'Δεν χρωστάμε πουθενά'} bodyClassName="p-0" className="self-start">
          <div className="space-y-3 px-5 pb-4">
            <SearchField value={search} onChange={setSearch} label="Αναζήτηση συνεργάτη" placeholder="Αναζήτηση…" />
            <div role="group" aria-label="Φίλτρο συνεργατών" className="flex flex-wrap gap-1.5">
              {([['owed', 'Τους χρωστάμε'], ['all', 'Όλοι'], ...Object.entries(PARTY_KIND_META).map(([key, meta]) => [key, meta.pluralLabel])] as Array<[string, string]>).map(([key, label]) => (
                <FilterChip key={key} active={kind === key} onClick={() => setKind(key as typeof kind)}>{label}</FilterChip>
              ))}
            </div>
          </div>
          <div className="max-h-[60vh] overflow-y-auto border-t border-slate-100 custom-scrollbar">
            {list.length === 0 && <EmptyNote title="Κανείς εδώ" detail="Πατήστε «Όλοι» για να τους δείτε όλους. Νέους συνεργάτες προσθέτετε από τους Προμηθευτές." />}
            {list.map((party) => {
              const balance = balanceById.get(party.id);
              const meta = PARTY_KIND_META[party.kind || 'supplier'];
              const KindIcon = meta.icon;
              const unbilled = unbilledByParty.get(party.id) || 0;
              return (
                <button
                  key={party.id}
                  type="button"
                  aria-pressed={selected?.id === party.id}
                  onClick={() => setSelectedId(party.id)}
                  className={`relative flex w-full items-center gap-3 border-b border-slate-100 px-5 py-2.5 text-left transition-colors last:border-b-0 ${selected?.id === party.id ? 'bg-laurel-50' : 'hover:bg-slate-50'}`}
                >
                  {selected?.id === party.id ? <span className="absolute inset-y-0 left-0 w-0.5 bg-laurel-500" aria-hidden /> : null}
                  {party.logo_url
                    ? <SupplierAvatar name={party.name} logoUrl={party.logo_url} size="sm" />
                    : <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600"><KindIcon size={16} aria-hidden /></span>}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-slate-900">{party.name}</span>
                    <span className="block truncate text-xs text-slate-500">
                      {meta.label}{unbilled ? ` · ${formatCount(unbilled, 'δουλειά', 'δουλειές')} για χρέωση` : ''}
                    </span>
                    {balance?.overdue ? <span className="block truncate text-xs font-medium text-amber-700">έπρεπε να πληρωθούν {formatEuro(balance.overdue, 0)}</span> : null}
                  </span>
                  <span className={`text-sm tabular-nums ${(balance?.balance || 0) > 0.01 ? 'font-semibold text-slate-900' : 'text-slate-500'}`}>{formatEuro(balance?.balance || 0, 0)}</span>
                </button>
              );
            })}
          </div>
          {billsWithoutParty.length > 0 && !search ? (
            <div className="border-t border-slate-200">
              <h3 className="px-5 pb-1 pt-4 text-sm font-semibold text-slate-900">Απλήρωτα χωρίς συνεργάτη</h3>
              <ul className="pb-2">
                {billsWithoutParty.map((row) => (
                  <li key={row.expense.id} className="flex items-center gap-3 px-5 py-2">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-slate-900">{row.expense.description || row.expense.doc_ref || 'Έξοδο'}</span>
                      <span className="block text-xs tabular-nums text-slate-500">{formatEuro(row.open)}</span>
                    </span>
                    <Button size="sm" onClick={() => onOpen({ kind: 'payment', target: billTarget(row) })}>Πληρωμή</Button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </SectionCard>

        {selected && selectedBalance ? (
          <div className="min-w-0 space-y-5">
            <section className="rounded-2xl border border-slate-200 bg-white">
              <div className="flex flex-wrap items-center gap-3 px-5 py-4">
                <SupplierAvatar name={selected.name} logoUrl={selected.logo_url} size="lg" />
                <div className="min-w-0 flex-1 basis-56">
                  <h2 className="font-display text-xl font-bold text-slate-900">{selected.name}</h2>
                  <p className="mt-0.5 text-sm text-slate-500">
                    {[PARTY_KIND_META[selected.kind || 'supplier'].label, selected.vat_number && `ΑΦΜ ${selected.vat_number}`, selected.iban && `IBAN ${selected.iban}`, selected.payment_terms_days ? `Πληρώνουμε σε ${selected.payment_terms_days} μέρες` : null].filter(Boolean).join(' · ')}
                  </p>
                  {!selected.vat_number && !selected.iban && !selected.payment_terms_days ? <p className="text-xs text-slate-500">ΑΦΜ και IBAN συμπληρώνονται από τους Προμηθευτές.</p> : null}
                </div>
                <div className="flex gap-2">
                  <Button icon={Plus} onClick={() => onOpen({ kind: 'expense', initial: { party_id: selected.id, category_id: selected.default_category_id || undefined, billing: selected.default_billing || undefined } })}>Μας χρέωσε</Button>
                  <Button icon={Wallet} onClick={() => onOpen({ kind: 'payment', target: partyTarget(selectedBalance, selected) })}>Τον πληρώσαμε</Button>
                </div>
              </div>
              <BalanceFigures balance={selectedBalance} />
            </section>

            <SegmentedControl<DetailView>
              value={view}
              onChange={setView}
              label="Στοιχεία συνεργάτη"
              options={[
                { value: 'statement', label: 'Κινήσεις' },
                { value: 'rates', label: 'Οι τιμές του' },
                { value: 'settlement', label: 'Δουλειές για χρέωση', count: unbilledByParty.get(selected.id) || undefined },
              ]}
            />

            {view === 'statement' && selectedBalance.open.length > 0 ? (
              <SectionCard title="Απλήρωτοι λογαριασμοί" bodyClassName="border-t border-slate-100">
                <ul>
                  {selectedBalance.open.map((row) => (
                    <li key={row.expense.id} className="flex items-center gap-3 border-b border-slate-100 px-5 py-2.5 last:border-b-0">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-slate-900">{row.expense.description || row.expense.doc_ref || 'Έξοδο'}</span>
                        <span className={`block text-xs ${row.dueDate < today ? 'text-amber-700' : 'text-slate-500'}`}>{row.dueDate < today ? 'έληξε' : 'λήγει'} {formatDay(row.dueDate)}</span>
                      </span>
                      <span className="text-sm font-semibold tabular-nums text-slate-900">{formatEuro(row.open)}</span>
                      <Button size="sm" onClick={() => onOpen({ kind: 'payment', target: billTarget(row, selected) })}>Πληρωμή</Button>
                    </li>
                  ))}
                </ul>
              </SectionCard>
            ) : null}
            {view === 'statement' && (
              <SectionCard title="Κινήσεις" subtitle="Τι μας χρέωσε και τι του πληρώσαμε, με τη σειρά" bodyClassName="border-t border-slate-200">
                {statement.length === 0 ? <EmptyNote title="Δεν έχουμε γράψει κάτι ακόμη" /> : (
                  <PartyStatementTable rows={[...statement].reverse()} onOpenExpense={(id) => { const initial = workspace.expenses.find((expense) => expense.id === id); if (initial) onOpen({ kind: 'expense', initial }); }} onRemovePayment={removePayment} />
                )}
              </SectionCard>
            )}
            {view === 'rates' && (
              <SectionCard title="Πόσο μας χρεώνει">
                {!isWorker && <p className="mb-3 rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-900">Οι τιμές χρειάζονται μόνο για όσους δουλεύουν για εμάς, όπως ο καρφωτής ή ο χρυσωτής. Αν είναι ένας από αυτούς, ορίστε τον ως «Συνεργάτη» στους Προμηθευτές.</p>}
                <RateCardEditor key={selected.id} partyId={selected.id} cards={workspace.rateCards.filter((card) => card.party_id === selected.id)} materials={materials} />
              </SectionCard>
            )}
            {view === 'statement' && workspace.expenses.some((expense) => expense.party_id === selected.id && expense.lines.length > 0) && <BookedResourceQuantitiesPanel expenses={workspace.expenses.filter((expense) => expense.party_id === selected.id)} categories={workspace.categories} materials={materials} products={products} periodLabel="Όσα έχουμε αγοράσει από εδώ" />}
            {view === 'settlement' && (
              <SectionCard title="Δουλειές για χρέωση" subtitle="Διαλέξτε τι έκανε. Υπολογίζουμε το ποσό με τις τιμές του και το γράφουμε στα έξοδα.">
                <StatementBuilder key={selected.id} party={selected} workspace={workspace} products={products} materials={materials} batches={batches} />
              </SectionCard>
            )}
          </div>
        ) : (
          <EmptyNote icon={Handshake} title="Διαλέξτε κάποιον από τη λίστα" />
        )}
      </div>
      ) : (
      <SectionCard title="Προμήθειες πλασιέ" subtitle="Τι κέρδισε ο καθένας από όσα έφυγαν, και τι του έχουμε ήδη δώσει" bodyClassName="border-t border-slate-200">
        {commissions.length === 0 ? <EmptyNote title="Δεν υπάρχουν προμήθειες ακόμη" /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-3xl text-sm">
              <thead>
                <tr className={TABLE_HEAD}>
                  <th className={TH}>Πλασιέ</th>
                  <th className={`${TH} text-right`}>Θα κερδίσει</th>
                  <th className={`${TH} text-right`}>Κέρδισε</th>
                  <th className={`${TH} text-right`}>Του δώσαμε</th>
                  <th className={`${TH} text-right`}>Του χρωστάμε</th>
                  <th className={TH}><span className="sr-only">Ενέργειες</span></th>
                </tr>
              </thead>
              <tbody>
                {commissions.map((commission) => (
                  <tr key={commission.sellerId} className={TABLE_ROW}>
                    <td className={`w-full max-w-0 ${TD}`}>
                      <div className="truncate font-medium text-slate-900">{commission.sellerName}</div>
                      <div className="truncate text-xs text-slate-500">{commission.lastPaidAt ? `Πληρώθηκε τελευταία ${formatDay(commission.lastPaidAt)}` : 'Δεν έχει πληρωθεί ακόμη'}</div>
                    </td>
                    <td className={`${TD} whitespace-nowrap text-right tabular-nums text-slate-500`}>{formatEuro(commission.pending)}</td>
                    <td className={`${TD} whitespace-nowrap text-right tabular-nums text-slate-700`}>{formatEuro(commission.earned)}</td>
                    <td className={`${TD} whitespace-nowrap text-right tabular-nums text-slate-700`}>{formatEuro(commission.paid)}</td>
                    <td className={`${TD} whitespace-nowrap text-right tabular-nums ${commission.owed > 0.01 ? 'font-semibold text-slate-900' : 'text-slate-500'}`}>{formatEuro(commission.owed)}</td>
                    <td className={`${TD} text-right`}><Button size="sm" disabled={commission.owed <= 0.01} onClick={() => setPayingCommission(commission)}>Πληρωμή</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>
      )}

      {payingCommission && <CommissionPayModal commission={payingCommission} workspace={workspace} onClose={() => setPayingCommission(null)} />}
    </div>
  );
}

function CommissionPayModal({ commission, workspace, onClose }: { commission: SellerCommission; workspace: FinanceWorkspace; onClose: () => void }) {
  const { showToast } = useUI();
  const category = workspace.categories.find((row) => row.link_kind === 'seller_commission' && !row.is_archived);
  const [amount, setAmount] = useState(amountToInput(commission.owed));
  const [billing, setBilling] = useState<FinanceBilling>('T');
  const [date, setDate] = useState(toIsoDate(new Date()));
  const rowId = useRowIds();
  const [sourceId] = useState(() => newCommissionSourceId(commission.sellerId));
  const pay = useFinanceMutation(async () => {
    const gross = roundMoney(parseAmount(amount));
    const expense = await financeRepository.saveExpense({
      id: rowId('expense'),
      category_id: category!.id,
      expense_date: date,
      description: `Προμήθεια ${commission.sellerName}`,
      amount_net: gross,
      vat_rate: 0,
      vat_amount: 0,
      amount_gross: gross,
      billing,
      source_kind: 'commission',
      source_id: sourceId,
      lines: [],
    });
    await financeRepository.savePayment({ id: rowId('payment'), expense_id: expense.id, amount: gross, paid_at: date, method: 'bank', billing });
  });

  const submit = async () => {
    if (!category) { showToast('Δημιουργήστε κατηγορία με σύνδεση «Προμήθειες πλασιέ».', 'error'); return; }
    if (parseAmount(amount) <= 0) { showToast('Γράψτε το ποσό.', 'error'); return; }
    try {
      await pay.mutateAsync(undefined);
      showToast('Η προμήθεια πληρώθηκε.', 'success');
      onClose();
    } catch (error) {
      showToast((error as Error).message, 'error');
    }
  };

  return (
    <FinanceModal icon={Handshake} eyebrow="Πληρωμή προμήθειας" title={commission.sellerName} onClose={onClose} busy={pay.isPending} size="sm"
      footer={<SaveButton busy={pay.isPending} onClick={submit}><Check size={16} /> Πληρωμή</SaveButton>}>
      <div className="space-y-4">
        <Field label="Ποσό" hint={`Χρωστάμε ${formatEuro(commission.owed)}`}><AmountInput value={amount} onChange={setAmount} large /></Field>
        <Field label="Ημερομηνία"><input type="date" value={date} onChange={(event) => setDate(event.target.value)} className={inputClass} /></Field>
        <GroupField label="Παραστατικό"><BillingToggle value={billing} onChange={setBilling} /></GroupField>
        <p className="text-xs text-slate-500">Θα γραφτεί στα έξοδα, στην κατηγορία «{category?.name || '—'}», ως πληρωμένο.</p>
      </div>
    </FinanceModal>
  );
}
