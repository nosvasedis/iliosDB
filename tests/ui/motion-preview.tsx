// Synthetic development fixture: the real moving parts with pretend data. Nothing leaves the page.
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '../../index.css';
import { UIProvider, useUI } from '../../components/UIProvider';
import { PageTabs, SegmentedControl, StoryCard } from '../../components/ui/kit';
import { LiveCurrency } from '../../components/ui/LiveNumber';
import { Money, StoryFigures } from '../../components/dashboard/DashboardKit';
import ProductionBoard, { type ProductionLane } from '../../components/production/ProductionBoard';
import { ProductionBatchCard } from '../../components/ProductionBatchCard';
import CategoryManager from '../../components/finance/CategoryManager';
import { financeRepository } from '../../features/finance/repository';
import { ProductionStage } from '../../types';

const saved: unknown[] = ((window as any).savedOrders = []);
const drops: string[] = ((window as any).drops = []);

const PERIODS = { week: 1240.5, month: 18734.9, year: 204318.07 };
const STAGES: Array<[ProductionStage, string, string]> = [
  [ProductionStage.Waxing, 'Παρασκευή', 'bg-slate-500'], [ProductionStage.Casting, 'Χυτήριο', 'bg-orange-500'],
  [ProductionStage.Setting, 'Καρφωτής', 'bg-purple-500'], [ProductionStage.Ready, 'Έτοιμα', 'bg-emerald-500'],
];
const batchOf = (id: number, stage: ProductionStage) => ({
  id: `b${id}`, sku: `RN${190 + id}`, variant_suffix: 'P', quantity: id + 1, current_stage: stage, customer_name: 'Δοκιμαστικός πελάτης',
  created_at: new Date().toISOString(), updated_at: '', priority: 'Normal', type: 'Νέα', requires_setting: true, requires_assembly: false,
}) as any;

function Board() {
  const [batches, setBatches] = useState(() => Array.from({ length: 14 }, (_, i) => batchOf(i, i < 9 ? ProductionStage.Waxing : ProductionStage.Ready)));
  const none = () => undefined;
  const lanes: ProductionLane[] = STAGES.map(([stage, label, bar]) => {
    const own = batches.filter((batch) => batch.current_stage === stage);
    return {
      key: stage, stage, label, icon: null, bar, tint: 'text-slate-600', batches: own, late: 0, grouped: own.length ? { Women: { 'Χωρίς συλλογή': own } } : {},
      renderBatch: (batch) => <ProductionBatchCard batch={batch} onMoveToStage={none} onEditNote={none} onToggleHold={none} onDelete={none} onClick={() => drops.push(`click ${batch.id}`)} onToggleSelect={none} />,
    };
  });
  return <div className="flex h-[34rem] flex-col">
    <ProductionBoard
      lanes={lanes} groupMode="gender" sortOrder="alpha" genderConfig={{ Women: { label: 'Γυναικεία', style: '' }, Unknown: { label: 'Άλλα', style: '' } }}
      multiSelectIds={new Set()} movingBatchIds={new Set()} onToggleGroupSelect={none} onOpenList={none} emptyBoard={null}
      onDrop={(lane, id) => { drops.push(`${id} ${lane.key}`); setBatches((rows) => rows.map((row) => (row.id === id ? { ...row, current_stage: lane.stage } : row))); }}
    />
  </div>;
}

const category = (id: string, name: string, position: number, parent_id: string | null = null) => ({ id, name, position, parent_id, is_archived: false }) as any;

function Fixture() {
  const { showToast } = useUI();
  const [period, setPeriod] = useState<keyof typeof PERIODS>('week');
  const [tab, setTab] = useState('a');
  const [tree, setTree] = useState(false);
  const [categories, setCategories] = useState([category('1', 'Λειτουργικά', 0), category('2', 'Εργατικά', 1), category('3', 'Υλικά', 2), category('11', 'Ρεύμα', 0, '1'), category('12', 'Τηλέφωνο', 1, '1'), category('13', 'Νερό', 2, '1')]);
  financeRepository.saveCategoryOrder = async (updates) => {
    await new Promise((resolve) => setTimeout(resolve, 600));
    saved.push(updates.map((row) => row.id));
    setCategories((rows) => rows.map((row) => ({ ...row, position: updates.find((update) => update.id === row.id)?.position ?? row.position })));
  };
  const value = PERIODS[period];
  return <div className="mx-auto max-w-6xl space-y-5 p-4 font-sans">
    <PageTabs label="Σελίδες" value={tab} onChange={setTab} options={[{ value: 'a', label: 'Επισκόπηση' }, { value: 'b', label: 'Παραγγελίες', count: 12 }, { value: 'c', label: 'Αποθήκη' }]} />
    <StoryCard
      title={<>Πουλήσαμε <Money live value={value} decimals={false} /> και μας έμειναν <Money live value={value * 0.41} decimals={false} />.</>}
      action={<SegmentedControl label="Περίοδος" value={period} onChange={setPeriod} options={[{ value: 'week', label: 'Εβδομάδα' }, { value: 'month', label: 'Μήνας' }, { value: 'year', label: 'Χρόνος' }]} />}
    >
      <StoryFigures label="Σύνολα" items={[{ id: 'x', label: 'Σύνολο με ΦΠΑ', value: <LiveCurrency value={value * 1.24} /> }, { id: 'y', label: 'Ίδιο, στατικό', value: <Money value={value * 1.24} /> }]} />
    </StoryCard>
    <div className="flex gap-2">
      <button type="button" id="toast" onClick={() => showToast('Η παραγγελία αποθηκεύτηκε.', 'success')}>toast</button>
      <button type="button" id="toast2" onClick={() => showToast('Δεν βρέθηκε ο κωδικός.', 'error')}>toast2</button>
      <button type="button" id="tree" onClick={() => setTree(true)}>tree</button>
    </div>
    <Board />
    {tree ? <CategoryManager workspace={{ categories, expenses: [] } as any} parties={[]} onClose={() => setTree(false)} /> : null}
  </div>;
}
createRoot(document.getElementById('root')!).render(<React.StrictMode><QueryClientProvider client={new QueryClient()}><UIProvider><Fixture /></UIProvider></QueryClientProvider></React.StrictMode>);
