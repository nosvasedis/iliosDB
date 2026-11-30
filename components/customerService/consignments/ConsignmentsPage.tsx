import React, { useMemo, useState } from 'react';
import { AlarmClock, Boxes, CheckCircle2, ClipboardCheck, Columns3, HandHeart, Layers, LayoutGrid, PackageCheck, Plus, SearchX, ShieldCheck, Users, Wallet } from 'lucide-react';
import DesktopPageHeader, { HeaderPrimaryButton } from '../../DesktopPageHeader';
import { BTN_PRIMARY, PAGE_CONTAINER } from '../../ui/designTokens';
import {
  CONSIGNMENT_COLUMNS,
  CONSIGNMENT_EVENT_LABELS,
  CONSIGNMENT_STATUS_LABELS,
  consignmentColumn,
  formatGreekMoney,
  formatGreekNumber,
  type ConsignmentColumnKey,
} from '../../../features/customerService';
import { CustomerAvatar } from '../../customers/customerUi';
import BulkConsignmentWorkbench from '../BulkConsignmentWorkbench';
import ConsignmentEditModal from '../ConsignmentEditModal';
import { useServiceController, type ConsignmentBundle } from '../useServiceController';
import ActivityFeed, { type ActivityItem } from '../shared/ActivityFeed';
import CustomerHeaderLine from '../shared/CustomerHeaderLine';
import OperationDialog from '../shared/OperationDialog';
import ServiceToolbar, { EMPTY_FILTERS, fullSku, matchesFilters, type SearchRecord, type ServiceFilters } from '../shared/ServiceToolbar';
import { useStoredView } from '../shared/useStoredView';
import { ActionMenu, CardGrid, CardSection, EmptyBoard, KanbanBoard, KanbanColumn, ROW_BUTTON, StageRail, type PillTone, type StageTile } from '../shared/serviceUi';
import ConsignmentCard from './ConsignmentCard';
import ConsignmentDrawer from './ConsignmentDrawer';
import QuickConsignmentForm from './QuickConsignmentForm';
import IliosLoader from '../../ui/IliosLoader';
import PageErrorState from '../../ui/PageErrorState';

const VIEWS = ['cards', 'board', 'clients', 'activity'] as const;
type View = (typeof VIEWS)[number];
type Stage = 'open' | 'overdue' | ConsignmentColumnKey;

const COLUMN_TONES: Record<ConsignmentColumnKey, PillTone> = { handoff: 'violet', at_customer: 'indigo', to_collect: 'amber', closed: 'emerald' };

interface StagedBundle {
  bundle: ConsignmentBundle;
  column: ConsignmentColumnKey;
}

function inStage(entry: StagedBundle, stage: Stage): boolean {
  // Η ακυρωμένη δεν είναι εκκρεμότητα, εκτός αν χρωστάει ή περιμένει επιστροφή.
  if (stage === 'open') return entry.column !== 'closed';
  if (stage === 'overdue') return entry.bundle.summary.overdue;
  // Χρωστούμενα υπάρχουν και σε όσες ο πελάτης κρατά ακόμη τεμάχια.
  if (stage === 'to_collect') return entry.column === 'to_collect' || entry.bundle.summary.due > 0;
  return entry.column === stage;
}

function sortForColumn(key: ConsignmentColumnKey, items: ConsignmentBundle[]): ConsignmentBundle[] {
  const copy = [...items];
  if (key === 'at_customer') return copy.sort((a, b) => Number(b.summary.overdue) - Number(a.summary.overdue) || (a.entry.review_due_at || '').localeCompare(b.entry.review_due_at || ''));
  if (key === 'to_collect') return copy.sort((a, b) => b.summary.due - a.summary.due);
  return copy.sort((a, b) => (b.entry.updated_at || b.entry.created_at).localeCompare(a.entry.updated_at || a.entry.created_at));
}

const isAtCustomer = (bundle: ConsignmentBundle) => ['active', 'partially_settled'].includes(bundle.entry.status);
const piecesOf = (bundle: ConsignmentBundle) => bundle.lines.reduce((sum, line) => sum + Number(line.quantity || 0), 0);

export default function ConsignmentsPage() {
  const [form, setForm] = useState<{ customerId?: string } | null>(null);
  const [showBulk, setShowBulk] = useState(false);
  const ctl = useServiceController({ loadOrders: Boolean(form) || showBulk });
  const [view, setView] = useStoredView<View>('ilios.consignments.view', VIEWS);
  const [stage, setStage] = useState<Stage>('open');
  const [filters, setFilters] = useState<ServiceFilters>(EMPTY_FILTERS);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);

  // Όλες όσες ταιριάζουν στην αναζήτηση, με το στάδιό τους.
  const matching = useMemo<StagedBundle[]>(() => ctl.consignmentBundles
    .filter(({ entry, lines }) => matchesFilters(
      { customerId: entry.customer_id, pieces: lines.map((line) => ({ sku: line.product_sku, variantSuffix: line.variant_suffix })) },
      filters,
      [entry.code, ctl.customerName(entry.customer_id), entry.source_order_id, entry.notes, ...lines.map((line) => `${line.product_sku}${line.variant_suffix || ''}`)],
    ))
    .map((bundle) => ({ bundle, column: consignmentColumn(bundle.entry, bundle.summary) })), [ctl.consignmentBundles, ctl.customerName, filters]);

  const shown = useMemo(() => matching.filter((entry) => inStage(entry, stage)), [matching, stage]);

  const columns = useMemo(() => CONSIGNMENT_COLUMNS.map((column) => ({
    ...column,
    items: sortForColumn(column.key, shown.filter((entry) => entry.column === column.key).map((entry) => entry.bundle)),
  })), [shown]);

  const tiles = useMemo<Array<StageTile<Stage>>>(() => {
    const of = (key: Stage) => matching.filter((entry) => inStage(entry, key)).map((entry) => entry.bundle);
    const handoff = of('handoff');
    const atCustomer = of('at_customer');
    const collect = of('to_collect');
    const overdue = of('overdue');
    const open = of('open');
    const pending = atCustomer.reduce((sum, bundle) => sum + (isAtCustomer(bundle) ? bundle.summary.pending : 0), 0);
    const value = atCustomer.reduce((sum, bundle) => sum + (isAtCustomer(bundle) ? bundle.summary.value : 0), 0);
    const due = matching.reduce((sum, entry) => sum + entry.bundle.summary.due, 0);
    return [
      { value: 'open', label: 'Εκκρεμείς', count: open.length, caption: 'όλα όσα τρέχουν', icon: <Layers size={16} />, tone: 'slate' },
      { value: 'handoff', label: 'Προς παράδοση', count: handoff.length, caption: `${formatGreekNumber(handoff.reduce((sum, bundle) => sum + piecesOf(bundle), 0))} τεμ.`, icon: <PackageCheck size={16} />, tone: 'violet' },
      { value: 'at_customer', label: 'Στον πελάτη', count: atCustomer.length, caption: `${formatGreekNumber(pending)} τεμ. · ${formatGreekMoney(value)}`, icon: <HandHeart size={16} />, tone: 'indigo' },
      { value: 'to_collect', label: 'Προς είσπραξη', count: collect.length, caption: due > 0 ? `οφείλονται ${formatGreekMoney(due)}` : 'καμία οφειλή', icon: <Wallet size={16} />, tone: 'amber' },
      { value: 'overdue', label: 'Εκπρόθεσμες', count: overdue.length, caption: 'θέλουν επανέλεγχο', icon: <AlarmClock size={16} />, tone: 'rose', alert: true },
      { value: 'closed', label: 'Ολοκληρωμένες', count: of('closed').length, caption: 'κλεισμένες', icon: <CheckCircle2 size={16} />, tone: 'emerald' },
    ];
  }, [matching]);

  const byClient = useMemo(() => {
    const groups = new Map<string, ConsignmentBundle[]>();
    for (const { bundle } of shown) {
      if (!groups.has(bundle.entry.customer_id)) groups.set(bundle.entry.customer_id, []);
      groups.get(bundle.entry.customer_id)!.push(bundle);
    }
    return [...groups.entries()]
      .map(([id, bundles]) => ({
        id,
        bundles: bundles.sort((a, b) => b.entry.created_at.localeCompare(a.entry.created_at)),
        pending: bundles.reduce((sum, bundle) => sum + (isAtCustomer(bundle) ? bundle.summary.pending : 0), 0),
        value: bundles.reduce((sum, bundle) => sum + (isAtCustomer(bundle) ? bundle.summary.value : 0), 0),
        due: bundles.reduce((sum, bundle) => sum + bundle.summary.due, 0),
      }))
      .sort((a, b) => b.due - a.due || b.pending - a.pending);
  }, [shown]);

  const activity = useMemo<ActivityItem[]>(() => {
    const byId = new Map(matching.map((entry) => [entry.bundle.entry.id, entry.bundle.entry]));
    return [...(ctl.data?.consignmentEvents || [])]
      .filter((event) => byId.has(event.consignment_id))
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, 150)
      .map((event) => {
        const entry = byId.get(event.consignment_id)!;
        return { id: event.id, recordId: entry.id, label: CONSIGNMENT_EVENT_LABELS[event.event_type] || 'Κίνηση', at: event.created_at, code: entry.code, customerId: entry.customer_id, customerName: ctl.customerName(entry.customer_id) };
      });
  }, [ctl.customerName, ctl.data?.consignmentEvents, matching]);

  const records = useMemo<SearchRecord[]>(() => ctl.consignmentBundles.map(({ entry, lines }) => ({
    id: entry.id,
    code: entry.code,
    customerId: entry.customer_id,
    caption: `${CONSIGNMENT_STATUS_LABELS[entry.status]} · ${lines.slice(0, 3).map((line) => fullSku({ sku: line.product_sku, variantSuffix: line.variant_suffix })).join(', ')}${lines.length > 3 ? '…' : ''}`,
    pieces: lines.map((line) => ({ sku: line.product_sku, variantSuffix: line.variant_suffix || '' })),
  })), [ctl.consignmentBundles]);

  const selected = ctl.consignmentBundles.find((bundle) => bundle.entry.id === selectedId) || null;
  const editing = ctl.consignmentBundles.find((bundle) => bundle.entry.id === editingId) || null;
  const renderCard = (bundle: ConsignmentBundle) => <ConsignmentCard key={bundle.entry.id} ctl={ctl} bundle={bundle} onOpen={() => setSelectedId(bundle.entry.id)} compact={view === 'board'} />;
  const hasAny = ctl.consignmentBundles.length > 0;
  const startNew = (customerId?: string) => setForm({ customerId });
  const filtering = Boolean(filters.query || filters.customerId || filters.sku);
  // Πού αλλού υπάρχουν αποτελέσματα, όταν το επιλεγμένο στάδιο είναι άδειο.
  const elsewhere = shown.length === 0 && matching.length > 0
    ? tiles.find((tile) => tile.value !== stage && tile.count > 0)
    : undefined;

  const noResults = (
    <EmptyBoard
      icon={<SearchX size={30} />}
      title={filtering ? 'Δεν βρέθηκε κάτι σε αυτό το στάδιο' : 'Τίποτα σε αυτό το στάδιο'}
      text={elsewhere ? `Υπάρχουν ${formatGreekNumber(elsewhere.count)} στο «${elsewhere.label}».` : filtering ? 'Δοκιμάστε άλλη λέξη ή καθαρίστε την αναζήτηση.' : 'Όλα είναι τακτοποιημένα εδώ.'}
      action={(
        <div className="flex flex-wrap justify-center gap-2">
          {elsewhere && <button type="button" className={ROW_BUTTON} onClick={() => setStage(elsewhere.value)}>Εμφάνιση «{elsewhere.label}»</button>}
          {filtering && <button type="button" className={ROW_BUTTON} onClick={() => setFilters(EMPTY_FILTERS)}>Καθαρισμός αναζήτησης</button>}
        </div>
      )}
    />
  );

  return (
    <div className={`${PAGE_CONTAINER} min-h-full bg-slate-50 px-3 py-4 sm:px-5 lg:px-7`}>
      <div className="mx-auto flex w-full max-w-[1700px] flex-col gap-4">
        <DesktopPageHeader
          icon={HandHeart}
          title="Παρακαταθήκες"
          subtitle="Τεμάχια σε πελάτες, που πληρώνονται όταν πουληθούν."
          tail={(
            <>
              <HeaderPrimaryButton icon={Plus} onClick={() => startNew(filters.customerId || undefined)}>Νέα Παρακαταθήκη</HeaderPrimaryButton>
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
        ) : !hasAny ? (
          <EmptyBoard
            icon={<Boxes size={32} />}
            title="Καμία Παρακαταθήκη ακόμη"
            text="Δώστε τεμάχια σε έναν πελάτη για να τα πουλήσει· εδώ θα βλέπετε τι έχει, τι πούλησε και τι σας οφείλει."
            action={<button type="button" className={BTN_PRIMARY} onClick={() => startNew()}><Plus size={16} /> Πρώτη Παρακαταθήκη</button>}
          />
        ) : (
          <>
            <ServiceToolbar<View>
              filters={filters}
              onChange={setFilters}
              placeholder="Αναζήτηση: πελάτης, κωδικός προϊόντος, αριθμός Παρακαταθήκης…"
              customers={ctl.customers}
              stats={ctl.customerStats}
              focus="consignments"
              records={records}
              products={ctl.productBySku}
              onOpenRecord={setSelectedId}
              view={view}
              onView={setView}
              views={[
                { value: 'cards', label: 'Κάρτες', icon: <LayoutGrid size={13} /> },
                { value: 'board', label: 'Πίνακας', icon: <Columns3 size={13} /> },
                { value: 'clients', label: 'Ανά πελάτη', icon: <Users size={13} /> },
                { value: 'activity', label: 'Κινήσεις', icon: <ClipboardCheck size={13} /> },
              ]}
            />

            {view !== 'activity' && <StageRail<Stage> tiles={tiles} value={stage} onChange={setStage} />}

            {view === 'activity' ? (
              <ActivityFeed items={activity} onOpen={setSelectedId} />
            ) : shown.length === 0 ? (
              noResults
            ) : view === 'board' ? (
              <KanbanBoard>
                {columns
                  .filter((column) => (stage === 'open' ? column.key !== 'closed' : column.items.length > 0))
                  .map((column) => (
                    <KanbanColumn key={column.key} title={column.label} hint={column.hint} tone={COLUMN_TONES[column.key]} items={column.items} renderItem={renderCard} emptyText={column.key === 'handoff' ? 'Όλα παραδόθηκαν' : undefined} />
                  ))}
              </KanbanBoard>
            ) : view === 'cards' ? (
              <div className="space-y-6">
                {stage === 'overdue' ? (
                  <CardSection title="Εκπρόθεσμες" hint="Επικοινωνήστε με τον πελάτη για απολογισμό" tone="rose" items={sortForColumn('at_customer', shown.map((entry) => entry.bundle))} renderItem={renderCard} />
                ) : stage === 'to_collect' ? (
                  <CardSection title="Προς είσπραξη" hint="Οφειλές και επιστροφές που περιμένουν" tone="amber" items={sortForColumn('to_collect', shown.map((entry) => entry.bundle))} renderItem={renderCard} />
                ) : columns.map((column) => (
                  <CardSection key={column.key} title={column.label} hint={column.hint} tone={COLUMN_TONES[column.key]} items={column.items} renderItem={renderCard} />
                ))}
              </div>
            ) : (
              <div className="space-y-3">
                {byClient.map((group) => {
                  const name = ctl.customerName(group.id);
                  return (
                    <section key={group.id} aria-label={name} className="rounded-3xl border border-slate-200/70 bg-white p-3.5 shadow-xs">
                      <div className="mb-3 flex flex-wrap items-center gap-3">
                        <CustomerAvatar name={name} seed={group.id} size={46} />
                        <div className="min-w-0 flex-1">
                          <h2 className="truncate text-base font-black text-slate-900">{name}</h2>
                          <div className="text-xs text-slate-500"><CustomerHeaderLine customer={ctl.customerById.get(group.id)} /></div>
                        </div>
                        <dl className="flex gap-5 text-right">
                          <div><dd className="text-base font-black tabular-nums text-slate-900">{formatGreekNumber(group.pending)}</dd><dt className="text-[10px] font-bold text-slate-400">τεμ. έχει</dt></div>
                          <div><dd className="text-base font-black tabular-nums text-slate-900">{formatGreekMoney(group.value)}</dd><dt className="text-[10px] font-bold text-slate-400">αξία</dt></div>
                          {group.due > 0 && <div><dd className="text-base font-black tabular-nums text-rose-600">{formatGreekMoney(group.due)}</dd><dt className="text-[10px] font-bold text-rose-400">οφείλει</dt></div>}
                        </dl>
                        <button type="button" className={ROW_BUTTON} onClick={() => startNew(group.id)}><Plus size={13} /> Νέα</button>
                      </div>
                      <CardGrid>{group.bundles.map(renderCard)}</CardGrid>
                    </section>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>

      {selected && (
        <ConsignmentDrawer ctl={ctl} bundle={selected} onClose={() => setSelectedId(null)} onEdit={() => { setSelectedId(null); setEditingId(selected.entry.id); }} />
      )}
      {form && (
        <QuickConsignmentForm ctl={ctl} presetCustomerId={form.customerId} onClose={() => setForm(null)} onOpenBulk={() => { setForm(null); setShowBulk(true); }} />
      )}
      {showBulk && (
        <BulkConsignmentWorkbench
          customers={ctl.customers}
          products={ctl.products}
          orders={ctl.orders}
          existingOrderLineIds={ctl.existingOrderLineIds}
          warehouses={ctl.sourceWarehouses}
          defaultSellerId={ctl.defaultSellerId}
          canSeeCost={ctl.canSeeCost}
          stats={ctl.customerStats}
          onClose={() => setShowBulk(false)}
          onSubmit={async (groups) => { if (await ctl.createConsignments(groups, false)) setShowBulk(false); }}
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
          stats={ctl.customerStats}
          saving={ctl.actions.updatePendingConsignment.isPending}
          onClose={() => setEditingId(null)}
          onSubmit={async (input) => {
            if (await ctl.safeAction(() => ctl.actions.updatePendingConsignment.mutateAsync(input), 'Η Παρακαταθήκη ενημερώθηκε.')) setEditingId(null);
          }}
        />
      )}
      <OperationDialog ctl={ctl} />
    </div>
  );
}
