import React, { useMemo, useState } from 'react';
import { Check, Handshake, Plus, Wallet } from 'lucide-react';
import type { GlobalSettings, Material, Product, ProductionBatch, Supplier } from '../../types';
import { formatCount } from '../../utils/numberFormat';
import { useUI } from '../UIProvider';
import { useFinanceMutation } from '../../hooks/api/useFinance';
import { financeRepository } from '../../features/finance/repository';
import { newCommissionSourceId, type SellerCommission } from '../../features/finance/commissions';
import { buildPartyStatement, type PartyBalance } from '../../features/finance/expenseLedger';
import { formatEuro, roundMoney, toIsoDate } from '../../features/finance/financeMath';
import type { FinanceBilling, FinanceExpense, FinancePartyKind, FinanceWorkspace } from '../../features/finance/types';
import ExpenseEditor from './ExpenseEditor';
import PaymentModal from './PaymentModal';
import RateCardEditor from './RateCardEditor';
import StatementBuilder from './StatementBuilder';
import BookedResourceQuantitiesPanel from './BookedResourceQuantitiesPanel';
import { BalanceFigures, PartyStatementTable } from './PartyStatement';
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

export default function PartnersTab({ workspace, parties, partyBalances, commissions, products, materials, batches, settings }: {
  workspace: FinanceWorkspace;
  parties: Supplier[];
  partyBalances: PartyBalance[];
  commissions: SellerCommission[];
  products: Product[];
  materials: Material[];
  batches: ProductionBatch[];
  settings?: GlobalSettings | null;
}) {
  const [kind, setKind] = useState<FinancePartyKind | 'all' | 'owed'>(() => (partyBalances.some((balance) => balance.balance > 0.01) || workspace.assignments.some((assignment) => !assignment.statement_id) ? 'owed' : 'all'));
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [view, setView] = useState<DetailView>('statement');
  const [paying, setPaying] = useState<PartyBalance | null>(null);
  const [editing, setEditing] = useState<Partial<FinanceExpense> | null>(null);
  const [payingCommission, setPayingCommission] = useState<SellerCommission | null>(null);

  const balanceById = useMemo(() => new Map(partyBalances.map((balance) => [balance.partyId, balance])), [partyBalances]);
  const unbilledByParty = useMemo(() => {
    const counts = new Map<string, number>();
    workspace.assignments.filter((assignment) => !assignment.statement_id).forEach((assignment) => counts.set(assignment.party_id, (counts.get(assignment.party_id) || 0) + 1));
    return counts;
  }, [workspace.assignments]);

  const list = useMemo(() => {
    const term = search.trim().toLocaleLowerCase('el');
    return parties
      .filter((party) => {
        const balance = balanceById.get(party.id);
        if (kind === 'owed' && !((balance?.balance || 0) > 0.01 || unbilledByParty.has(party.id))) return false;
        if (kind !== 'all' && kind !== 'owed' && (party.kind || 'supplier') !== kind) return false;
        return !term || party.name.toLocaleLowerCase('el').includes(term);
      })
      .sort((a, b) => (balanceById.get(b.id)?.balance || 0) - (balanceById.get(a.id)?.balance || 0) || a.name.localeCompare(b.name, 'el'));
  }, [parties, balanceById, unbilledByParty, kind, search]);

  const selected = parties.find((party) => party.id === selectedId) || list[0];
  const selectedBalance: PartyBalance | undefined = selected ? (balanceById.get(selected.id) || { partyId: selected.id, party: selected, billed: 0, paid: 0, balance: 0, credit: 0, open: [], overdue: 0 }) : undefined;
  const statement = useMemo(() => (selected ? buildPartyStatement(selected.id, workspace.expenses, workspace.expensePayments, workspace.categories) : []), [selected, workspace]);
  const totalOwed = partyBalances.reduce((sum, balance) => sum + Math.max(0, balance.balance), 0);
  const isWorker = (selected?.kind || 'supplier') === 'worker';

  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-[18rem_minmax(0,1fr)] xl:grid-cols-[21rem_minmax(0,1fr)]">
        <SectionCard title="Με ποιους δουλεύουμε" subtitle={totalOwed > 0.01 ? `Χρωστάμε συνολικά ${formatEuro(totalOwed, 0)}` : 'Δεν χρωστάμε πουθενά'} bodyClassName="p-0" className="self-start">
          <div className="space-y-3 px-5 pb-4">
            <SearchField value={search} onChange={setSearch} label="Αναζήτηση συνεργάτη" placeholder="Αναζήτηση…" />
            <div role="group" aria-label="Φίλτρο συνεργατών" className="flex flex-wrap gap-1.5">
              {([['owed', 'Τους χρωστάμε'], ['all', 'Όλοι'], ...Object.entries(PARTY_KIND_META).map(([key, meta]) => [key, meta.label])] as Array<[string, string]>).map(([key, label]) => (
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
                  <Button icon={Plus} onClick={() => setEditing({ party_id: selected.id, category_id: selected.default_category_id || undefined, billing: selected.default_billing || undefined })}>Έξοδο</Button>
                  <Button icon={Wallet} onClick={() => setPaying(selectedBalance)}>Πληρωμή</Button>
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

            {view === 'statement' && (
              <SectionCard title="Κινήσεις" subtitle="Τι μας χρέωσε και τι του πληρώσαμε, με τη σειρά" bodyClassName="border-t border-slate-200">
                {statement.length === 0 ? <EmptyNote title="Δεν έχουμε γράψει κάτι ακόμη" /> : (
                  <PartyStatementTable rows={[...statement].reverse()} onOpenExpense={(id) => setEditing(workspace.expenses.find((expense) => expense.id === id) || null)} />
                )}
              </SectionCard>
            )}
            {view === 'rates' && (
              <SectionCard title="Πόσο μας χρεώνει">
                {!isWorker && <p className="mb-3 rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-900">Οι τιμές χρειάζονται μόνο για όσους δουλεύουν για εμάς, όπως ο καρφωτής ή ο χρυσωτής. Αν είναι ένας από αυτούς, ορίστε τον ως «Συνεργάτη» στους Προμηθευτές.</p>}
                <RateCardEditor partyId={selected.id} cards={workspace.rateCards.filter((card) => card.party_id === selected.id)} materials={materials} />
              </SectionCard>
            )}
            {view === 'statement' && statement.length > 0 && <BookedResourceQuantitiesPanel expenses={workspace.expenses.filter((expense) => expense.party_id === selected.id)} categories={workspace.categories} materials={materials} products={products} periodLabel="Όσα έχουμε αγοράσει από εδώ" />}
            {view === 'settlement' && (
              <SectionCard title="Δουλειές για χρέωση" subtitle="Διαλέξτε τι έκανε. Υπολογίζουμε το ποσό με τις τιμές του και το γράφουμε στα έξοδα.">
                <StatementBuilder party={selected} workspace={workspace} products={products} materials={materials} batches={batches} />
              </SectionCard>
            )}
          </div>
        ) : (
          <EmptyNote icon={Handshake} title="Διαλέξτε κάποιον από τη λίστα" />
        )}
      </div>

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

      {paying && <PaymentModal balance={paying} party={paying.party || parties.find((party) => party.id === paying.partyId)} onClose={() => setPaying(null)} />}
      {editing && <ExpenseEditor workspace={workspace} parties={parties} settings={settings} initial={editing} onClose={() => setEditing(null)} />}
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
  const pay = useFinanceMutation(async () => {
    const gross = roundMoney(parseAmount(amount));
    const expense = await financeRepository.saveExpense({
      category_id: category!.id,
      expense_date: date,
      description: `Προμήθεια ${commission.sellerName}`,
      amount_net: gross,
      vat_rate: 0,
      vat_amount: 0,
      amount_gross: gross,
      billing,
      source_kind: 'commission',
      source_id: newCommissionSourceId(commission.sellerId),
      lines: [],
    });
    await financeRepository.savePayment({ expense_id: expense.id, amount: gross, paid_at: date, method: 'bank', billing });
  });

  const submit = async () => {
    if (!category) { showToast('Δημιουργήστε κατηγορία με σύνδεση «Προμήθειες πλασιέ».', 'error'); return; }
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
