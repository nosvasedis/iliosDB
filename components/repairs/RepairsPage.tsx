import React, { useMemo, useState } from 'react';
import { ChevronRight, Hammer, History, Plus, ScrollText, SearchX, Wrench } from 'lucide-react';
import type { RepairItem } from '../../types';
import { REPAIR_EVENT_LABELS, REPAIR_STATUS_LABELS, isRepairClosed, repairColumn, repairOutstanding, type RepairColumnKey } from '../../features/repairs';
import { formatGreekDateOnly, formatGreekMoney, formatGreekNumber, matchesSearch } from '../../features/records';
import DesktopPageHeader, { HeaderPrimaryButton } from '../DesktopPageHeader';
import ActivityFeed, { type ActivityItem } from '../records/ActivityFeed';
import PieceThumb from '../records/PieceThumb';
import { EmptyRecords, ROW_BUTTON } from '../records/recordUi';
import { SkuCode, customerCaption } from '../records/visuals';
import { BTN_PRIMARY, PAGE_CONTAINER } from '../ui/designTokens';
import IliosLoader from '../ui/IliosLoader';
import PageErrorState from '../ui/PageErrorState';
import { PageTabs, SearchField, StatusPill, type Tone } from '../ui/kit';
import QuickRepairForm from './QuickRepairForm';
import RepairOperations from './RepairOperations';
import RepairSheet from './RepairSheet';
import RepairStageBadge from './RepairStageBadge';
import RepairTicket from './RepairTicket';
import { REPAIR_LATE_DAYS, RepairAge, repairDays } from './repairActions';
import { useRepairController, type RepairController } from './useRepairController';

type Tab = 'bench' | 'closed' | 'activity';
type OpenColumn = Exclude<RepairColumnKey, 'history'>;

/** Η διαδρομή του κοσμήματος, με τη σειρά που περνά από τα χέρια μας. */
const ROUTE: Array<{ key: OpenColumn; label: string }> = [
  { key: 'received', label: 'Παραλαβή' },
  { key: 'production', label: 'Παραγωγή' },
  { key: 'quality', label: 'Έλεγχος' },
  { key: 'ready', label: 'Έτοιμες' },
];

/** Ό,τι περιμένει δική μας κίνηση, από το πιο κοντά στον πελάτη προς τα πίσω. */
const TO_DO: Array<{ key: OpenColumn; title: string; hint: string }> = [
  { key: 'ready', title: 'Έτοιμες για παράδοση', hint: 'Ειδοποιήστε τον πελάτη' },
  { key: 'quality', title: 'Για έλεγχο', hint: 'Εγκρίνετε ή στείλτε ξανά για δουλειά' },
  { key: 'received', title: 'Παραλήφθηκαν', hint: 'Δεν έχουν μπει στην Παραγωγή' },
  { key: 'on_hold', title: 'Σε αναμονή', hint: 'Η εργασία έχει σταματήσει' },
];

const CLOSED_TONE: Record<string, Tone> = { delivered: 'success', irreparable: 'danger', cancelled: 'neutral' };

function RouteStrip({ counts, value, onChange }: { counts: Record<OpenColumn, number>; value: OpenColumn | null; onChange: (value: OpenColumn | null) => void }) {
  const step = (key: OpenColumn, label: string) => {
    const active = value === key;
    const count = counts[key];
    return (
      <button key={key} type="button" aria-pressed={active} aria-label={`${label}: ${count}`} onClick={() => onChange(active ? null : key)} className={`flex min-h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl px-2 text-sm transition-colors max-sm:flex-col max-sm:gap-0 max-sm:py-1.5 sm:px-3 ${active ? 'bg-laurel-100 text-laurel-800' : 'hover:bg-slate-100'}`}>
        <span className={`text-lg font-semibold tabular-nums ${active ? 'text-laurel-800' : count > 0 ? 'text-slate-900' : 'text-slate-400'}`}>{formatGreekNumber(count)}</span>
        <span className={`truncate max-sm:text-xs ${active ? 'text-laurel-800' : 'text-slate-600'}`}>{label}</span>
      </button>
    );
  };
  return (
    <div role="group" aria-label="Διαδρομή επισκευής" className="flex items-center rounded-2xl border border-slate-200 bg-white p-1">
      {ROUTE.map(({ key, label }, index) => (
        <React.Fragment key={key}>
          {index > 0 && <ChevronRight size={16} className="shrink-0 text-slate-300 max-sm:hidden" aria-hidden />}
          {step(key, label)}
        </React.Fragment>
      ))}
      {counts.on_hold > 0 && <><span className="mx-1 h-6 w-px shrink-0 bg-slate-200" aria-hidden />{step('on_hold', 'Σε αναμονή')}</>}
    </div>
  );
}

function RepairRow({ ctl, item, onOpen, tail }: { ctl: RepairController; item: RepairItem; onOpen: () => void; tail: React.ReactNode }) {
  const product = item.product_sku ? ctl.productBySku.get(item.product_sku) : undefined;
  const name = ctl.customerName(item.customer_id);
  return (
    <button type="button" aria-label={`${name} · ${item.code}`} onClick={onOpen} className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-slate-50">
      {item.product_sku
        ? <PieceThumb size="md" product={product} sku={`${item.product_sku}${item.variant_suffix || ''}`} />
        : <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-500"><Wrench size={18} aria-hidden /></span>}
      <span className="min-w-0 flex-1">
        <span className="line-clamp-1 text-sm font-semibold text-slate-900">{item.description}</span>
        <span className="mt-0.5 flex min-w-0 items-center gap-2 text-xs text-slate-500">
          <span className="truncate">{name}</span>
          {item.product_sku && <SkuCode size="sm" sku={item.product_sku} suffix={item.variant_suffix} gender={product?.gender} />}
        </span>
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1">{tail}</span>
    </button>
  );
}

const LIST = 'divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white';

export default function RepairsPage() {
  const [form, setForm] = useState<{ previous: RepairItem | null } | null>(null);
  const ctl = useRepairController({ loadPurchases: Boolean(form) });
  const [tab, setTab] = useState<Tab>('bench');
  const [step, setStep] = useState<OpenColumn | null>(null);
  const [query, setQuery] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const { customerName, customerById, liveRepairBatch } = ctl;
  // Ο πλασιέ βλέπει ποσά μόνο αφού ανοίξει κάτι, ποτέ στη λίστα.
  const showDue = !ctl.isSeller;
  const items = useMemo(() => ctl.data?.repairItems || [], [ctl.data?.repairItems]);
  const found = useMemo(() => items.filter((item) => matchesSearch(
    [item.code, customerName(item.customer_id), customerCaption(customerById.get(item.customer_id)).phone, item.product_sku ? `${item.product_sku}${item.variant_suffix || ''}` : '', item.description, item.source_order_id],
    query,
  )), [items, customerById, customerName, query]);

  /** Οι ανοιχτές ανά βήμα· πρώτες όσες περιμένουν περισσότερο. */
  const bench = useMemo(() => {
    const groups: Record<OpenColumn, RepairItem[]> = { received: [], production: [], quality: [], ready: [], on_hold: [] };
    for (const item of found) {
      if (item.is_archived || isRepairClosed(item)) continue;
      const batch = liveRepairBatch(item);
      groups[repairColumn(item, !!batch, !!batch?.on_hold) as OpenColumn].push(item);
    }
    for (const group of Object.values(groups)) group.sort((a, b) => a.created_at.localeCompare(b.created_at));
    return groups;
  }, [found, liveRepairBatch]);
  const open = Object.values(bench).flat();
  const counts = { received: bench.received.length, production: bench.production.length, quality: bench.quality.length, ready: bench.ready.length, on_hold: bench.on_hold.length };
  const late = open.filter((item) => repairDays(item) > REPAIR_LATE_DAYS).length;
  const toDo = TO_DO.filter(({ key }) => bench[key].length > 0 && (step === null || step === key));
  const inWorkshop = step === null || step === 'production' ? bench.production : [];

  const closed = useMemo(() => found
    .filter((item) => (showArchived ? item.is_archived : !item.is_archived && isRepairClosed(item)))
    .sort((a, b) => (b.delivered_at || b.updated_at).localeCompare(a.delivered_at || a.updated_at)), [found, showArchived]);

  const activity = useMemo<ActivityItem[]>(() => {
    const byId = new Map(found.map((item) => [item.id, item]));
    return [...(ctl.data?.repairEvents || [])]
      .filter((event) => byId.has(event.repair_item_id))
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, 150)
      .map((event) => {
        const item = byId.get(event.repair_item_id)!;
        return { id: event.id, recordId: item.id, label: REPAIR_EVENT_LABELS[event.event_type] || 'Κίνηση', at: event.created_at, code: item.code, customerId: item.customer_id, customerName: customerName(item.customer_id) };
      });
  }, [ctl.data?.repairEvents, customerName, found]);

  const outstanding = items.filter((item) => !item.is_archived).reduce((sum, item) => sum + repairOutstanding(ctl.chargeByRepairId.get(item.id)), 0);
  const selected = items.find((item) => item.id === selectedId) || null;
  const openRework = (item: RepairItem) => { setSelectedId(null); setForm({ previous: item }); };
  const startNew = () => setForm({ previous: null });
  const searching = Boolean(query.trim());

  const closedRow = (item: RepairItem) => {
    const due = showDue ? repairOutstanding(ctl.chargeByRepairId.get(item.id)) : 0;
    return (
      <RepairRow key={item.id} ctl={ctl} item={item} onOpen={() => setSelectedId(item.id)} tail={(
        <>
          <StatusPill tone={CLOSED_TONE[item.status] || 'neutral'}>{REPAIR_STATUS_LABELS[item.status]}</StatusPill>
          <span className="text-xs tabular-nums text-slate-500">{due > 0 ? <strong className="font-semibold text-red-700">χρωστά {formatGreekMoney(due)}</strong> : formatGreekDateOnly(item.delivered_at || item.updated_at)}</span>
        </>
      )} />
    );
  };

  return (
    <div className={`${PAGE_CONTAINER} px-3 py-4 sm:px-5 md:p-0`}>
      <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-4">
        <DesktopPageHeader
          icon={Wrench}
          title="Επισκευές"
          subtitle={open.length > 0 && !searching
            ? `${formatGreekNumber(open.length)} στον πάγκο${late > 0 ? `, ${formatGreekNumber(late)} πάνω από ${REPAIR_LATE_DAYS} ημέρες` : ''}${showDue && outstanding > 0 ? `. Ανείσπρακτα ${formatGreekMoney(outstanding)}` : ''}.`
            : 'Κοσμήματα πελατών που φτιάχνουμε και επιστρέφουμε.'}
          tail={<HeaderPrimaryButton icon={Plus} onClick={startNew}>Νέα παραλαβή</HeaderPrimaryButton>}
        />

        {ctl.isLoading ? (
          <IliosLoader variant="section" detail="Επισκευές" />
        ) : ctl.error ? (
          <PageErrorState message="Δεν ήταν δυνατή η φόρτωση των επισκευών." detail={ctl.error.message} />
        ) : items.length === 0 ? (
          <EmptyRecords
            icon={<Hammer size={30} />}
            title="Καμία επισκευή ακόμη"
            text="Καταχωρίστε ένα κόσμημα που φέρνει ο πελάτης. Παίρνει δικό του αριθμό, μπαίνει στην Παραγωγή και το παρακολουθείτε μέχρι την παράδοση."
            action={<button type="button" className={BTN_PRIMARY} onClick={startNew}><Plus size={16} /> Πρώτη παραλαβή</button>}
          />
        ) : (
          <>
            <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 border-b border-slate-200">
              <PageTabs<Tab>
                label="Ενότητες επισκευών"
                className="border-b-0"
                value={tab}
                onChange={setTab}
                options={[
                  { value: 'bench', label: 'Πάγκος', icon: Hammer, count: open.length },
                  { value: 'closed', label: 'Παλαιότερες', icon: History },
                  { value: 'activity', label: 'Κινήσεις', icon: ScrollText },
                ]}
              />
              <SearchField label="Αναζήτηση" className="mb-2 w-full sm:w-80" placeholder="Πελάτης, αριθμός ή βλάβη" value={query} onChange={setQuery} />
            </div>

            {tab === 'activity' ? (
              <ActivityFeed items={activity} onOpen={setSelectedId} />
            ) : tab === 'closed' ? (
              <div className="space-y-3">
                <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 text-sm text-slate-700">
                  <input type="checkbox" className="h-4 w-4 accent-ink" checked={showArchived} onChange={(event) => setShowArchived(event.target.checked)} /> Μόνο αρχειοθετημένες
                </label>
                {closed.length === 0 ? <EmptyRecords icon={<History size={26} />} title="Καμία επισκευή εδώ" text={searching ? 'Δοκιμάστε άλλη λέξη.' : 'Όσες παραδίδονται ή κλείνουν εμφανίζονται εδώ.'} /> : <div className={LIST}>{closed.map(closedRow)}</div>}
              </div>
            ) : open.length === 0 ? (
              <>
                <EmptyRecords
                  icon={searching ? <SearchX size={26} /> : <Hammer size={28} />}
                  title={searching ? 'Δεν βρέθηκε στον πάγκο' : 'Ο πάγκος είναι άδειος'}
                  text={searching ? (closed.length > 0 ? 'Υπάρχει όμως στις παλαιότερες, παρακάτω.' : 'Δοκιμάστε άλλη λέξη.') : 'Όλα τα κοσμήματα έχουν επιστρέψει στους πελάτες τους.'}
                />
                {closed.length > 0 && (
                  <section aria-label="Τελευταίες" className="space-y-2.5">
                    <div className="flex items-center justify-between gap-3">
                      <h2 className="font-display text-lg font-bold text-slate-900">Τελευταίες</h2>
                      {closed.length > 5 && <button type="button" className={ROW_BUTTON} onClick={() => setTab('closed')}>Όλες</button>}
                    </div>
                    <div className={LIST}>{closed.slice(0, 5).map(closedRow)}</div>
                  </section>
                )}
              </>
            ) : (
              <>
                <RouteStrip counts={counts} value={step} onChange={setStep} />
                {toDo.length === 0 && inWorkshop.length === 0 ? (
                  <EmptyRecords icon={<Wrench size={26} />} title="Καμία επισκευή σε αυτό το βήμα" text="Οι υπόλοιπες βρίσκονται αλλού στη διαδρομή." action={<button type="button" className={ROW_BUTTON} onClick={() => setStep(null)}>Όλος ο πάγκος</button>} />
                ) : (
                  <div className={`grid items-start gap-x-8 gap-y-6 ${toDo.length > 0 && inWorkshop.length > 0 ? 'lg:grid-cols-[minmax(0,1fr)_24rem]' : ''}`}>
                    {toDo.length > 0 && (
                      <div className="min-w-0 space-y-6">
                        {toDo.map(({ key, title, hint }) => (
                          <section key={key} aria-label={title}>
                            <h2 className="font-display mb-2.5 text-lg font-bold text-slate-900">{title} <span className="ml-1 text-sm font-normal text-slate-500">{hint}</span></h2>
                            <div className="space-y-3">{bench[key].map((item) => <RepairTicket key={item.id} ctl={ctl} item={item} onOpen={() => setSelectedId(item.id)} onRework={openRework} />)}</div>
                          </section>
                        ))}
                      </div>
                    )}
                    {inWorkshop.length > 0 && (
                      <section aria-label="Στα χέρια του εργαστηρίου" className="min-w-0">
                        <h2 className="font-display mb-2.5 text-lg font-bold text-slate-900">Στην Παραγωγή <span className="ml-1 text-sm font-normal text-slate-500">δουλεύονται τώρα</span></h2>
                        <div className={LIST}>
                          {inWorkshop.map((item) => (
                            <RepairRow key={item.id} ctl={ctl} item={item} onOpen={() => setSelectedId(item.id)} tail={<><RepairStageBadge item={item} batch={liveRepairBatch(item)} /><RepairAge item={item} /></>} />
                          ))}
                        </div>
                      </section>
                    )}
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>

      {selected && <RepairSheet ctl={ctl} item={selected} onClose={() => setSelectedId(null)} onRework={openRework} />}
      {form && <QuickRepairForm ctl={ctl} previousRepairItem={form.previous} onClose={() => setForm(null)} />}
      <RepairOperations ctl={ctl} />
    </div>
  );
}
