import { skuTraitTest } from '../../utils/skuTraits';
import React, { useMemo, useState } from 'react';
import { ChevronRight, Gem, HandHeart, Layers, Plus, ScrollText, SearchX, ShieldCheck, Users } from 'lucide-react';
import {
  CONSIGNMENT_EVENT_LABELS,
  accountMatches,
  buildConsignmentAccounts,
  isAtCustomer,
  placedPieces,
  sortAccounts,
  type AccountFilter,
  type ConsignmentAccount,
  type PlacedPiece,
} from '../../features/consignments';
import { calendarDaysUntil, formatGreekMoney, formatGreekNumber, matchesSearch } from '../../features/records';
import DesktopPageHeader, { HeaderPrimaryButton } from '../DesktopPageHeader';
import ActivityFeed, { type ActivityItem } from '../records/ActivityFeed';
import PieceThumb from '../records/PieceThumb';
import { ActionMenu, EmptyRecords, ROW_BUTTON, RecordDrawer } from '../records/recordUi';
import { SkuCode, VariantTags, customerCaption } from '../records/visuals';
import { useMediaQuery } from '../shell/viewport';
import { BTN_PRIMARY, PAGE_CONTAINER } from '../ui/designTokens';
import IliosLoader from '../ui/IliosLoader';
import PageErrorState from '../ui/PageErrorState';
import { FilterChip, PageTabs, SearchField } from '../ui/kit';
import BulkConsignmentWorkbench from './BulkConsignmentWorkbench';
import ConsignmentEditModal from './ConsignmentEditModal';
import ConsignmentOperations from './ConsignmentOperations';
import CustomerAccount from './CustomerAccount';
import QuickConsignmentForm from './QuickConsignmentForm';
import { ReviewDate } from './consignmentActions';
import { useConsignmentController, type ConsignmentController } from './useConsignmentController';

type Tab = 'customers' | 'pieces' | 'activity';

const FILTERS: Array<{ value: AccountFilter; label: string; dot?: string }> = [
  { value: 'open', label: 'Ανοιχτοί' },
  { value: 'review', label: 'Για επανέλεγχο', dot: 'bg-red-600' },
  { value: 'due', label: 'Οφείλουν', dot: 'bg-amber-500' },
  { value: 'handoff', label: 'Θέλουν τακτοποίηση', dot: 'bg-sky-600' },
  { value: 'closed', label: 'Κλειστοί' },
];

/** Μία γραμμή του καθολικού: ποιος, πόσα κρατά και τι ζητά. */
function AccountRow({ ctl, account, share, active, onSelect }: { ctl: ConsignmentController; account: ConsignmentAccount; /** 0–100, ως προς τον πελάτη με τη μεγαλύτερη αξία. */ share: number; active: boolean; onSelect: () => void }) {
  const name = ctl.customerName(account.customerId);
  const { town } = customerCaption(ctl.customerById.get(account.customerId));
  const quiet = account.pieces === 0 && account.due === 0;
  return (
    <button type="button" aria-current={active || undefined} aria-label={name} onClick={onSelect} className={`relative block w-full px-4 py-3 text-left outline-hidden transition-colors focus-visible:bg-slate-100 ${active ? 'bg-laurel-50' : 'hover:bg-slate-50'}`}>
      {active && <span className="absolute inset-y-0 left-0 w-1 bg-laurel-500" aria-hidden />}
      <span className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 truncate text-sm font-semibold text-slate-900">{name}</span>
        {!ctl.isSeller && <span className={`shrink-0 text-sm font-semibold tabular-nums ${quiet ? 'text-slate-400' : 'text-slate-900'}`}>{formatGreekMoney(account.value)}</span>}
      </span>
      <span className="mt-0.5 flex items-baseline justify-between gap-3 text-xs text-slate-500">
        <span className="min-w-0 truncate">{town || 'Χωρίς περιοχή'}</span>
        <span className="shrink-0 tabular-nums">{formatGreekNumber(account.pieces)} τεμ.</span>
      </span>
      {share > 0 && !ctl.isSeller && <span className="mt-2 block h-1 overflow-hidden rounded-full bg-slate-100" aria-hidden><span className="block h-full rounded-full bg-violet-600" style={{ width: `${share}%` }} /></span>}
      <span className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 empty:hidden">
        {account.pieces > 0 && <ReviewDate date={account.nextReview} overdue={account.overdue} dueSoon={account.dueSoon} />}
        {account.due > 0 && !ctl.isSeller && <span className="text-xs font-semibold tabular-nums text-red-700">οφείλει {formatGreekMoney(account.due)}</span>}
        {account.waitingHandoff > 0 && <span className="text-xs font-medium text-sky-800">{account.waitingHandoff === 1 ? 'δελτίο προς παράδοση' : `${account.waitingHandoff} δελτία προς παράδοση`}</span>}
        {account.returnsToCheck > 0 && <span className="text-xs font-medium text-sky-800">επιστροφή για έλεγχο</span>}
      </span>
    </button>
  );
}

function PlacedPieceRow({ ctl, piece, onOpen }: { ctl: ConsignmentController; piece: PlacedPiece; onOpen: (customerId: string) => void }) {
  const product = ctl.productBySku.get(piece.sku);
  return (
    <li className="flex gap-4 px-4 py-4 sm:px-5">
      <PieceThumb size="xl" product={product} sku={`${piece.sku}${piece.variantSuffix}`} quantity={piece.pieces} />
      <div className="grid min-w-0 flex-1 gap-3 md:grid-cols-[13rem_minmax(0,1fr)] md:gap-6">
        <div className="min-w-0">
          <SkuCode size="lg" sku={piece.sku} suffix={piece.variantSuffix} gender={product?.gender} />
          <div className="mt-0.5"><VariantTags suffix={piece.variantSuffix} gender={product?.gender} product={product} /></div>
          {!ctl.isSeller && <div className="mt-1 text-xs tabular-nums text-slate-500">{formatGreekMoney(piece.value)}</div>}
        </div>
        <ul className="divide-y divide-slate-100">
          {piece.holders.map((holder) => {
            const days = holder.since ? -(calendarDaysUntil(holder.since) ?? 0) : null;
            return (
              <li key={holder.lineId}>
                <button type="button" onClick={() => onOpen(holder.customerId)} className="flex min-h-11 w-full items-center gap-3 text-left text-sm transition-colors hover:text-laurel-700">
                  <span className="min-w-0 flex-1 truncate font-medium text-slate-900">{ctl.customerName(holder.customerId)}</span>
                  {holder.sizeInfo && <span className="shrink-0 text-xs text-slate-500">μέγ. {holder.sizeInfo}</span>}
                  <span className="shrink-0 text-xs tabular-nums text-slate-500">{days == null ? '' : days === 0 ? 'από σήμερα' : `${formatGreekNumber(days)} ημ.`}</span>
                  <span className="w-14 shrink-0 text-right font-semibold tabular-nums text-slate-900">{formatGreekNumber(holder.quantity)} τεμ.</span>
                  <ChevronRight size={15} className="shrink-0 text-slate-400" aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </li>
  );
}

export default function ConsignmentsPage() {
  const [form, setForm] = useState<{ customerId?: string } | null>(null);
  const [showBulk, setShowBulk] = useState(false);
  const ctl = useConsignmentController({ loadOrders: Boolean(form) || showBulk });
  const sideBySide = useMediaQuery('(min-width: 1024px)');
  const [tab, setTab] = useState<Tab>('customers');
  const [filter, setFilter] = useState<AccountFilter>('open');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);

  const { consignmentBundles: bundles, customerName, customerById } = ctl;
  // Ο πλασιέ βλέπει ποσά μόνο αφού ανοίξει τον πελάτη: ούτε στη λίστα ούτε με αυτόματο άνοιγμα του πρώτου.
  const showAmounts = !ctl.isSeller;
  const accounts = useMemo(() => sortAccounts(buildConsignmentAccounts(bundles)), [bundles]);
  const found = useMemo(() => accounts.filter((account) => {
    const { town, phone } = customerCaption(customerById.get(account.customerId));
    return matchesSearch([customerName(account.customerId), town, phone, ...[...account.open, ...account.closed].flatMap(({ entry, lines }) => [entry.code, entry.notes, ...lines.map((line) => `${line.product_sku}${line.variant_suffix || ''}`)])], query);
  }), [accounts, customerById, customerName, query]);
  // Όσο γράφεται αναζήτηση ψάχνει παντού, αλλιώς «χάνονται» οι κλεισμένοι.
  const listed = query.trim() ? found : found.filter((account) => accountMatches(account, filter));
  const maxValue = Math.max(0, ...listed.map((account) => account.value));

  const chosen = listed.find((account) => account.customerId === selectedId);
  const shownAccount = chosen ?? (sideBySide && showAmounts ? listed[0] : undefined);

  const totals = useMemo(() => ({
    value: accounts.reduce((sum, account) => sum + account.value, 0),
    pieces: accounts.reduce((sum, account) => sum + account.pieces, 0),
    holders: accounts.filter((account) => account.pieces > 0).length,
    due: accounts.reduce((sum, account) => sum + account.due, 0),
  }), [accounts]);

  const pieces = useMemo(() => placedPieces(bundles).filter((piece) => skuTraitTest(query, { names: true })?.({ sku: piece.sku, suffix: piece.variantSuffix }) || matchesSearch([`${piece.sku}${piece.variantSuffix}`, ...piece.holders.flatMap((holder) => [customerName(holder.customerId), holder.code])], query)), [bundles, customerName, query]);
  const placedCount = useMemo(() => new Set(bundles.filter(isAtCustomer).flatMap(({ lines }) => lines.filter((line) => line.pending_quantity > 0).map((line) => `${line.product_sku}|${line.variant_suffix || ''}`))).size, [bundles]);

  const activity = useMemo<ActivityItem[]>(() => {
    const byId = new Map(bundles.map(({ entry }) => [entry.id, entry]));
    return [...(ctl.data?.consignmentEvents || [])]
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .flatMap((event) => {
        const entry = byId.get(event.consignment_id);
        if (!entry || !matchesSearch([entry.code, customerName(entry.customer_id)], query)) return [];
        return [{ id: event.id, recordId: entry.customer_id, label: CONSIGNMENT_EVENT_LABELS[event.event_type] || 'Κίνηση', at: event.created_at, code: entry.code, customerId: entry.customer_id, customerName: customerName(entry.customer_id) }];
      })
      .slice(0, 150);
  }, [bundles, ctl.data?.consignmentEvents, customerName, query]);

  const editing = bundles.find((bundle) => bundle.entry.id === editingId) || null;
  const openAccount = (customerId: string) => {
    const account = accounts.find((candidate) => candidate.customerId === customerId);
    setQuery('');
    setFilter(account && account.open.length === 0 ? 'closed' : 'open');
    setSelectedId(customerId);
    setTab('customers');
  };

  return (
    <div className={`${PAGE_CONTAINER} px-3 py-4 sm:px-5 md:p-0`}>
      <div className="mx-auto flex w-full max-w-[1700px] flex-col gap-4">
        <DesktopPageHeader
          icon={HandHeart}
          title="Παρακαταθήκες"
          subtitle={totals.pieces > 0
            ? `${formatGreekNumber(totals.pieces)} ${totals.pieces === 1 ? 'τεμάχιο' : 'τεμάχια'} σε ${formatGreekNumber(totals.holders)} ${totals.holders === 1 ? 'πελάτη' : 'πελάτες'}${showAmounts ? `, αξίας ${formatGreekMoney(totals.value)}${totals.due > 0 ? `. Οφείλονται ${formatGreekMoney(totals.due)}` : ''}` : ''}.`
            : 'Τι κρατά κάθε πελάτης και τι οφείλει.'}
          tail={(
            <>
              <HeaderPrimaryButton icon={Plus} onClick={() => setForm({})}>Νέα Παρακαταθήκη</HeaderPrimaryButton>
              <ActionMenu actions={[
                { key: 'bulk', label: 'Μαζική δημιουργία (πολλοί πελάτες)', icon: <Layers size={14} />, onSelect: () => setShowBulk(true) },
                { key: 'check', label: 'Έλεγχος συμφωνίας αποθήκης', icon: <ShieldCheck size={14} />, onSelect: () => void ctl.checkConsignmentInventory(), hidden: !ctl.canSeeCost },
              ]} />
            </>
          )}
        />

        {ctl.isLoading ? (
          <IliosLoader variant="section" detail="Παρακαταθήκες" />
        ) : ctl.error ? (
          <PageErrorState message="Δεν ήταν δυνατή η φόρτωση των παρακαταθηκών." detail={ctl.error.message} />
        ) : bundles.length === 0 ? (
          <EmptyRecords
            icon={<HandHeart size={30} />}
            title="Καμία παρακαταθήκη ακόμη"
            text="Καταχωρίστε τα κομμάτια που αφήνετε σε έναν πελάτη. Θα βλέπετε εδώ τι κρατά, τι πούλησε και τι οφείλει."
            action={<button type="button" className={BTN_PRIMARY} onClick={() => setForm({})}><Plus size={16} /> Πρώτη Παρακαταθήκη</button>}
          />
        ) : (
          <>
            <PageTabs<Tab>
              label="Ενότητες παρακαταθηκών"
              value={tab}
              onChange={setTab}
              options={[
                { value: 'customers', label: 'Πελάτες', icon: Users, count: accounts.filter((account) => account.open.length > 0).length },
                { value: 'pieces', label: 'Κομμάτια έξω', icon: Gem, count: placedCount },
                { value: 'activity', label: 'Κινήσεις', icon: ScrollText },
              ]}
            />

            {tab === 'customers' ? (
              <div className="grid items-start gap-6 lg:grid-cols-[21rem_minmax(0,1fr)] xl:grid-cols-[24rem_minmax(0,1fr)]">
                <div className="min-w-0 space-y-3 lg:sticky lg:top-4">
                  <SearchField skuAware="names" label="Αναζήτηση" placeholder="Πελάτης, κωδικός ή δελτίο" value={query} onChange={setQuery} />
                  {!query.trim() && (
                    <div className="ilios-no-scrollbar -mx-3 flex gap-1.5 overflow-x-auto px-3 lg:mx-0 lg:flex-wrap lg:px-0">
                      {FILTERS.map(({ value, label, dot }) => {
                        if (value === 'due' && !showAmounts) return null;
                        const count = accounts.filter((account) => accountMatches(account, value)).length;
                        if (count === 0 && value !== 'open' && value !== filter) return null;
                        return <FilterChip key={value} active={filter === value} dot={dot} count={count} onClick={() => setFilter(value)} className="max-lg:h-10">{label}</FilterChip>;
                      })}
                    </div>
                  )}
                  {listed.length === 0 ? (
                    <EmptyRecords
                      icon={<SearchX size={26} />}
                      title={query.trim() ? 'Δεν βρέθηκε πελάτης' : 'Κανένας πελάτης εδώ'}
                      text={query.trim() ? 'Δοκιμάστε όνομα, κωδικό προϊόντος ή αριθμό δελτίου.' : 'Όλα είναι τακτοποιημένα.'}
                      action={<button type="button" className={ROW_BUTTON} onClick={() => { setQuery(''); setFilter(accounts.some((account) => account.open.length > 0) ? 'open' : 'closed'); }}>Εμφάνιση όλων</button>}
                    />
                  ) : (
                    <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white lg:max-h-[calc(100dvh-15rem)] lg:overflow-y-auto">
                      {listed.map((account) => (
                        <AccountRow key={account.customerId} ctl={ctl} account={account} share={maxValue > 0 ? (account.value / maxValue) * 100 : 0} active={sideBySide && account === shownAccount} onSelect={() => setSelectedId(account.customerId)} />
                      ))}
                    </div>
                  )}
                </div>
                {sideBySide && shownAccount && (
                  <CustomerAccount key={shownAccount.customerId} ctl={ctl} account={shownAccount} onNew={() => setForm({ customerId: shownAccount.customerId })} onEdit={setEditingId} />
                )}
                {sideBySide && !shownAccount && listed.length > 0 && (
                  <EmptyRecords icon={<Users size={26} />} title="Διαλέξτε πελάτη" text="Εδώ θα δείτε τι κρατά, τι πούλησε και τι οφείλει." />
                )}
              </div>
            ) : (
              <>
                <SearchField label="Αναζήτηση" className="max-w-xl" placeholder={tab === 'pieces' ? 'Κωδικός ή πελάτης' : 'Πελάτης ή δελτίο'} value={query} onChange={setQuery} />
                {tab === 'activity' ? (
                  <ActivityFeed items={activity} onOpen={openAccount} />
                ) : pieces.length === 0 ? (
                  <EmptyRecords icon={<Gem size={26} />} title={query.trim() ? 'Δεν βρέθηκε κομμάτι' : 'Κανένα κομμάτι έξω'} text={query.trim() ? 'Δεν υπάρχει σε πελάτη κομμάτι με αυτά τα στοιχεία.' : 'Όλα τα κομμάτια έχουν πουληθεί ή επιστραφεί.'} />
                ) : (
                  <ul className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white">{pieces.map((piece) => <PlacedPieceRow key={piece.key} ctl={ctl} piece={piece} onOpen={openAccount} />)}</ul>
                )}
              </>
            )}
          </>
        )}
      </div>

      {!sideBySide && tab === 'customers' && shownAccount && (
        <RecordDrawer title={customerName(shownAccount.customerId)} eyebrow="Λογαριασμός παρακαταθήκης" onClose={() => setSelectedId(null)}>
          <CustomerAccount key={shownAccount.customerId} ctl={ctl} account={shownAccount} showName={false} onNew={() => setForm({ customerId: shownAccount.customerId })} onEdit={setEditingId} />
        </RecordDrawer>
      )}
      {form && <QuickConsignmentForm ctl={ctl} presetCustomerId={form.customerId} onClose={() => setForm(null)} onOpenBulk={() => { setForm(null); setShowBulk(true); }} />}
      {showBulk && (
        <BulkConsignmentWorkbench
          customers={ctl.customers}
          products={ctl.products}
          orders={ctl.orders}
          existingOrderLineIds={ctl.existingOrderLineIds}
          warehouses={ctl.sourceWarehouses}
          defaultSellerId={ctl.defaultSellerId}
          canSeeCost={ctl.canSeeCost}
          notes={ctl.customerNotes}
          onClose={() => setShowBulk(false)}
          onSubmit={async (groups) => {
            const saved = await ctl.createConsignments(groups, false);
            if (saved) setShowBulk(false);
            return saved;
          }}
          saving={ctl.actions.createBulkConsignments.isPending}
        />
      )}
      {editing && (
        <ConsignmentEditModal
          entry={editing.entry}
          lines={editing.lines}
          customers={ctl.customers}
          products={ctl.products}
          warehouses={ctl.sourceWarehouses}
          canSeeCost={ctl.canSeeCost}
          notes={ctl.customerNotes}
          saving={ctl.actions.updatePendingConsignment.isPending}
          onClose={() => setEditingId(null)}
          onSubmit={async (input) => {
            if (await ctl.safeAction(() => ctl.actions.updatePendingConsignment.mutateAsync(input), 'Η Παρακαταθήκη ενημερώθηκε.')) setEditingId(null);
          }}
        />
      )}
      <ConsignmentOperations ctl={ctl} />
    </div>
  );
}
