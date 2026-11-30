import React, { useMemo, useState } from 'react';
import { Archive, ClipboardCheck, ClipboardList, Columns3, Factory, History, Inbox, Layers, LayoutGrid, PackageCheck, PauseCircle, Plus, SearchCheck, SearchX, Users, Wrench } from 'lucide-react';
import type { RepairItem } from '../../../types';
import DesktopPageHeader, { HeaderPrimaryButton } from '../../DesktopPageHeader';
import { BTN_PRIMARY, PAGE_CONTAINER } from '../../ui/designTokens';
import {
  REPAIR_COLUMNS,
  REPAIR_EVENT_LABELS,
  REPAIR_STATUS_LABELS,
  daysSince,
  formatGreekDateOnly,
  formatGreekMoney,
  formatGreekNumber,
  isRepairClosed,
  repairColumn,
  repairOutstanding,
  type RepairColumnKey,
} from '../../../features/customerService';
import { CustomerAvatar } from '../../customers/customerUi';
import ConsignmentSkuThumb from '../ConsignmentSkuThumb';
import { useServiceController } from '../useServiceController';
import ActivityFeed, { type ActivityItem } from '../shared/ActivityFeed';
import CustomerHeaderLine from '../shared/CustomerHeaderLine';
import OperationDialog from '../shared/OperationDialog';
import ServiceToolbar, { EMPTY_FILTERS, matchesFilters, type SearchRecord, type ServiceFilters, type SkuRef } from '../shared/ServiceToolbar';
import { useStoredView } from '../shared/useStoredView';
import { CardGrid, CardSection, EmptyBoard, KanbanBoard, KanbanColumn, ROW_BUTTON, StageRail, StatusPill, type PillTone, type StageTile } from '../shared/serviceUi';
import { SkuCode } from '../shared/visuals';
import RepairCard, { REPAIR_LATE_DAYS } from './RepairCard';
import RepairDrawer from './RepairDrawer';
import QuickRepairForm from './QuickRepairForm';
import IliosLoader from '../../ui/IliosLoader';
import PageErrorState from '../../ui/PageErrorState';

const VIEWS = ['board', 'cards', 'clients', 'history', 'activity'] as const;
type View = (typeof VIEWS)[number];
type ActiveColumn = Exclude<RepairColumnKey, 'history'>;
type Stage = 'open' | ActiveColumn;

const COLUMN_TONES: Record<ActiveColumn, PillTone> = {
  received: 'indigo', production: 'blue', quality: 'amber', ready: 'emerald', on_hold: 'slate',
};

const STAGE_ICONS: Record<ActiveColumn, React.ReactNode> = {
  received: <Inbox size={16} />,
  production: <Factory size={16} />,
  quality: <SearchCheck size={16} />,
  ready: <PackageCheck size={16} />,
  on_hold: <PauseCircle size={16} />,
};

const CLOSED_TONE: Record<string, PillTone> = { delivered: 'emerald', irreparable: 'rose', cancelled: 'slate' };

const piecesOf = (item: RepairItem): SkuRef[] => (item.product_sku ? [{ sku: item.product_sku, variantSuffix: item.variant_suffix || '' }] : []);

export default function RepairsPage() {
  const [form, setForm] = useState<{ previous: RepairItem | null; customerId?: string } | null>(null);
  const ctl = useServiceController({ loadOrders: Boolean(form) });
  const [view, setView] = useStoredView<View>('ilios.repairs.view', VIEWS);
  const [stage, setStage] = useState<Stage>('open');
  const [filters, setFilters] = useState<ServiceFilters>(EMPTY_FILTERS);
  const [showArchived, setShowArchived] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const allItems = ctl.data?.repairItems || [];
  const filtered = useMemo(() => allItems.filter((item) => matchesFilters(
    { customerId: item.customer_id, pieces: piecesOf(item) },
    filters,
    [item.code, ctl.customerName(item.customer_id), item.product_sku ? `${item.product_sku}${item.variant_suffix || ''}` : '', item.description, item.source_order_id],
  )), [allItems, ctl.customerName, filters]);

  /** Οι ανοιχτές με το στάδιό τους· οι παλαιότερες πρώτα, γιατί περιμένουν περισσότερο. */
  const active = useMemo(() => filtered
    .filter((item) => !item.is_archived && !isRepairClosed(item))
    .map((item) => {
      const batch = ctl.liveRepairBatch(item);
      return { item, column: repairColumn(item, !!batch, !!batch?.on_hold) as ActiveColumn };
    })
    .sort((a, b) => a.item.created_at.localeCompare(b.item.created_at)), [filtered, ctl.liveRepairBatch]);

  const shown = useMemo(() => active.filter((entry) => stage === 'open' || entry.column === stage), [active, stage]);

  const columns = useMemo(() => REPAIR_COLUMNS.map((column) => ({
    ...column,
    key: column.key as ActiveColumn,
    items: shown.filter((entry) => entry.column === column.key).map((entry) => entry.item),
  })), [shown]);

  const tiles = useMemo<Array<StageTile<Stage>>>(() => {
    const late = (items: typeof active) => items.filter((entry) => daysSince(entry.item.received_at || entry.item.created_at) > REPAIR_LATE_DAYS).length;
    const caption = (items: typeof active, fallback: string) => {
      const count = late(items);
      return count > 0 ? <span className="font-bold text-rose-500">{formatGreekNumber(count)} πάνω από {REPAIR_LATE_DAYS} ημέρες</span> : fallback;
    };
    return [
      { value: 'open' as const, label: 'Σε εξέλιξη', count: active.length, caption: caption(active, 'όλες οι ανοιχτές'), icon: <Layers size={16} />, tone: 'slate' as const },
      ...REPAIR_COLUMNS.map((column) => {
        const key = column.key as ActiveColumn;
        const items = active.filter((entry) => entry.column === key);
        return { value: key as Stage, label: column.label, count: items.length, caption: caption(items, column.hint), icon: STAGE_ICONS[key], tone: COLUMN_TONES[key] };
      }),
    ];
  }, [active]);

  const history = useMemo(
    () => filtered
      .filter((item) => (showArchived ? item.is_archived : !item.is_archived && isRepairClosed(item)))
      .sort((a, b) => (b.delivered_at || b.updated_at).localeCompare(a.delivered_at || a.updated_at)),
    [filtered, showArchived],
  );

  const byClient = useMemo(() => {
    const groups = new Map<string, RepairItem[]>();
    for (const { item } of shown) {
      if (!groups.has(item.customer_id)) groups.set(item.customer_id, []);
      groups.get(item.customer_id)!.push(item);
    }
    return [...groups.entries()].sort((a, b) => b[1].length - a[1].length);
  }, [shown]);

  const activity = useMemo<ActivityItem[]>(() => {
    const visible = new Map(filtered.map((item) => [item.id, item]));
    return [...(ctl.data?.repairEvents || [])]
      .filter((event) => visible.has(event.repair_item_id))
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, 150)
      .map((event) => {
        const item = visible.get(event.repair_item_id)!;
        return { id: event.id, recordId: item.id, label: REPAIR_EVENT_LABELS[event.event_type] || 'Κίνηση', at: event.created_at, code: item.code, customerId: item.customer_id, customerName: ctl.customerName(item.customer_id) };
      });
  }, [ctl.customerName, ctl.data?.repairEvents, filtered]);

  const records = useMemo<SearchRecord[]>(() => allItems.map((item) => ({
    id: item.id,
    code: item.code,
    customerId: item.customer_id,
    caption: `${REPAIR_STATUS_LABELS[item.status]} · ${item.description}`,
    pieces: piecesOf(item),
  })), [allItems]);

  const outstanding = filtered.filter((item) => !item.is_archived).reduce((sum, item) => sum + repairOutstanding(ctl.chargeByRepairId.get(item.id)), 0);
  const selected = allItems.find((item) => item.id === selectedId) || null;
  const openRework = (item: RepairItem) => { setSelectedId(null); setForm({ previous: item }); };
  const startNew = (customerId?: string) => setForm({ previous: null, customerId });
  const renderCard = (item: RepairItem) => <RepairCard key={item.id} ctl={ctl} item={item} onOpen={() => setSelectedId(item.id)} onRework={openRework} showSteps={view !== 'board'} />;
  const filtering = Boolean(filters.query || filters.customerId || filters.sku);
  const staged = view === 'board' || view === 'cards' || view === 'clients';
  const closedMatches = filtered.filter((item) => item.is_archived || isRepairClosed(item)).length;

  const noResults = (
    <EmptyBoard
      icon={filtering ? <SearchX size={30} /> : <Wrench size={30} />}
      title={filtering ? 'Δεν βρέθηκε ανοιχτή επισκευή' : 'Καμία επισκευή σε αυτό το στάδιο'}
      text={filtering && closedMatches > 0 ? `Υπάρχουν ${formatGreekNumber(closedMatches)} στο Ιστορικό.` : filtering ? 'Δοκιμάστε άλλη λέξη ή καθαρίστε την αναζήτηση.' : 'Όλα είναι τακτοποιημένα εδώ.'}
      action={(
        <div className="flex flex-wrap justify-center gap-2">
          {stage !== 'open' && active.length > 0 && <button type="button" className={ROW_BUTTON} onClick={() => setStage('open')}>Όλες σε εξέλιξη</button>}
          {filtering && closedMatches > 0 && <button type="button" className={ROW_BUTTON} onClick={() => setView('history')}>Άνοιγμα Ιστορικού</button>}
          {filtering && <button type="button" className={ROW_BUTTON} onClick={() => setFilters(EMPTY_FILTERS)}>Καθαρισμός αναζήτησης</button>}
        </div>
      )}
    />
  );

  return (
    <div className={`${PAGE_CONTAINER} min-h-full bg-slate-50 px-3 py-4 sm:px-5 lg:px-7`}>
      <div className="mx-auto flex w-full max-w-[1700px] flex-col gap-4">
        <DesktopPageHeader
          icon={Wrench}
          title="Επισκευές"
          subtitle="Από την παραλαβή μέχρι την παράδοση στον πελάτη."
          tail={(
            <>
              {outstanding > 0 && (
                <span className="inline-flex h-11 items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 text-xs font-bold text-amber-900">
                  Ανείσπρακτα <strong className="text-sm font-black tabular-nums">{formatGreekMoney(outstanding)}</strong>
                </span>
              )}
              <HeaderPrimaryButton icon={Plus} onClick={() => startNew(filters.customerId || undefined)}>Νέα παραλαβή</HeaderPrimaryButton>
            </>
          )}
        />

        {ctl.isLoading ? (
          <IliosLoader variant="section" detail="Επισκευές" />
        ) : ctl.error ? (
          <PageErrorState message="Δεν ήταν δυνατή η φόρτωση των επισκευών." detail={ctl.error.message} />
        ) : allItems.length === 0 ? (
          <EmptyBoard
            icon={<ClipboardList size={32} />}
            title="Καμία επισκευή ακόμη"
            text="Καταχωρίστε ένα κόσμημα που φέρνει ο πελάτης· μπαίνει αυτόματα στην Παραγωγή και το παρακολουθείτε μέχρι την παράδοση."
            action={<button type="button" className={BTN_PRIMARY} onClick={() => startNew()}><Plus size={16} /> Πρώτη παραλαβή</button>}
          />
        ) : (
          <>
            <ServiceToolbar<View>
              filters={filters}
              onChange={setFilters}
              placeholder="Αναζήτηση: πελάτης, κωδικός προϊόντος, αριθμός επισκευής, βλάβη…"
              customers={ctl.customers}
              stats={ctl.customerStats}
              focus="repairs"
              records={records}
              products={ctl.productBySku}
              onOpenRecord={setSelectedId}
              view={view}
              onView={setView}
              views={[
                { value: 'board', label: 'Πίνακας', icon: <Columns3 size={13} /> },
                { value: 'cards', label: 'Κάρτες', icon: <LayoutGrid size={13} /> },
                { value: 'clients', label: 'Ανά πελάτη', icon: <Users size={13} /> },
                { value: 'history', label: 'Ιστορικό', icon: <History size={13} /> },
                { value: 'activity', label: 'Κινήσεις', icon: <ClipboardCheck size={13} /> },
              ]}
            />

            {staged && <StageRail<Stage> tiles={tiles} value={stage} onChange={setStage} />}

            {staged && shown.length === 0 ? (
              noResults
            ) : view === 'board' ? (
              <KanbanBoard>
                {columns
                  .filter((column) => stage === 'open' || column.key === stage)
                  .map((column) => (
                    <KanbanColumn key={column.key} title={column.label} hint={column.hint} tone={COLUMN_TONES[column.key]} items={column.items} renderItem={renderCard} />
                  ))}
              </KanbanBoard>
            ) : view === 'cards' ? (
              <div className="space-y-6">
                {columns.map((column) => (
                  <CardSection key={column.key} title={column.label} hint={column.hint} tone={COLUMN_TONES[column.key]} items={column.items} renderItem={renderCard} />
                ))}
              </div>
            ) : view === 'clients' ? (
              <div className="space-y-3">
                {byClient.map(([id, items]) => {
                  const name = ctl.customerName(id);
                  return (
                    <section key={id} aria-label={name} className="rounded-3xl border border-slate-200/70 bg-white p-3.5 shadow-xs">
                      <div className="mb-3 flex flex-wrap items-center gap-3">
                        <CustomerAvatar name={name} seed={id} size={46} />
                        <div className="min-w-0 flex-1">
                          <h2 className="truncate text-base font-black text-slate-900">{name}</h2>
                          <div className="text-xs text-slate-500"><CustomerHeaderLine customer={ctl.customerById.get(id)} extra={[`${formatGreekNumber(items.length)} σε εξέλιξη`]} /></div>
                        </div>
                        <button type="button" className={ROW_BUTTON} onClick={() => startNew(id)}><Plus size={13} /> Νέα παραλαβή</button>
                      </div>
                      <CardGrid>{items.map(renderCard)}</CardGrid>
                    </section>
                  );
                })}
              </div>
            ) : view === 'history' ? (
              <div className="space-y-2">
                <label className="inline-flex cursor-pointer items-center gap-2 px-1 text-xs font-bold text-slate-500">
                  <input type="checkbox" className="accent-[#060b00]" checked={showArchived} onChange={(event) => setShowArchived(event.target.checked)} />
                  <Archive size={13} /> Μόνο αρχειοθετημένες
                </label>
                <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200/70 bg-white shadow-xs">
                  {history.length === 0 && <p className="p-10 text-center text-sm text-slate-400">Δεν υπάρχουν κλεισμένες επισκευές.</p>}
                  {history.map((item) => {
                    const product = item.product_sku ? ctl.productBySku.get(item.product_sku) : undefined;
                    return (
                      <button key={item.id} type="button" className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition hover:bg-slate-50" onClick={() => setSelectedId(item.id)}>
                        {item.product_sku
                          ? <ConsignmentSkuThumb size="md" product={product} sku={`${item.product_sku}${item.variant_suffix || ''}`} />
                          : <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-400"><Wrench size={18} /></span>}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-black text-slate-800">{ctl.customerName(item.customer_id)} <span className="font-mono text-[11px] font-bold text-slate-400">{item.code}</span></span>
                          <span className="flex min-w-0 items-center gap-2 text-xs text-slate-500">
                            {item.product_sku && <SkuCode size="sm" sku={item.product_sku} suffix={item.variant_suffix} gender={product?.gender} />}
                            <span className="truncate">{item.description}</span>
                          </span>
                        </span>
                        {repairOutstanding(ctl.chargeByRepairId.get(item.id)) > 0 && (
                          <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800 ring-1 ring-amber-200">χρωστά {formatGreekMoney(repairOutstanding(ctl.chargeByRepairId.get(item.id)))}</span>
                        )}
                        <StatusPill tone={CLOSED_TONE[item.status] || 'slate'}>{REPAIR_STATUS_LABELS[item.status]}</StatusPill>
                        <span className="hidden w-24 shrink-0 text-right text-[11px] font-bold text-slate-400 sm:block">{formatGreekDateOnly(item.delivered_at || item.updated_at)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <ActivityFeed items={activity} onOpen={setSelectedId} />
            )}
          </>
        )}
      </div>

      {selected && <RepairDrawer ctl={ctl} item={selected} onClose={() => setSelectedId(null)} onRework={openRework} />}
      {form && <QuickRepairForm ctl={ctl} presetCustomerId={form.previous ? undefined : form.customerId} previousRepairItem={form.previous} onClose={() => setForm(null)} />}
      <OperationDialog ctl={ctl} />
    </div>
  );
}
