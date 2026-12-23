import React, { Suspense, useEffect, useState } from 'react';
import {
  Archive,
  FileCheck2,
  RefreshCw,
  Settings,
  Truck,
  List,
  ClipboardCheck,
  Package,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { useLegalSettings } from '../hooks/api/useLegalDocuments';
import { useRealtimeInvalidation } from '../hooks/api/useRealtimeInvalidation';
import { usePrint } from './PrintContext';
import { lazyWithChunkRecovery } from '../lib/chunkLoadRecovery';
import {
  applyInspectionDocumentMetadata,
  INSPECTION_DOCUMENT_TITLE,
} from '../lib/inspectionMode';
import type { LegalTab } from './LegalDocumentsPage';
import LegalOnlyPrintManager from './LegalOnlyPrintManager';
import IliosLoader from './ui/IliosLoader';
import NavRail from './navigation/NavRail';
import { useInspectionSnapshot } from '../hooks/api/useInspection';
import { useOfflineSync } from '../hooks/useOfflineSync';
import InspectionWorkspace, { InspectionStatusPanel, type InspectionExtraTab } from './inspection/InspectionWorkspace';
import type { InspectionFilters } from '../features/inspection/types';

const LegalDocumentsPage = lazyWithChunkRecovery(
  () => import('./LegalDocumentsPage'),
  import.meta.url,
);

type InspectionTab = LegalTab | InspectionExtraTab;
const inspectionNavItems: Array<{ id: InspectionTab; label: string; short: string; icon: LucideIcon }> = [
  { id: 'new', label: 'Δημιουργία', short: 'Δημιουργία', icon: FileCheck2 },
  { id: 'archive', label: 'Αρχείο', short: 'Αρχείο', icon: Archive },
  { id: 'registry', label: 'Μητρώο κωδικών', short: 'Μητρώο', icon: List },
  { id: 'readiness', label: 'Πληρότητα & πηγές', short: 'Πληρότητα', icon: ClipboardCheck },
  { id: 'inventory', label: 'Εσωτερικά υπόλοιπα', short: 'Υπόλοιπα', icon: Package },
  { id: 'third_parties', label: 'Αγαθά τρίτων', short: 'Αγαθά τρίτων', icon: Users },
  { id: 'sync', label: 'Συγχρονισμός', short: 'Συγχρονισμός', icon: RefreshCw },
  { id: 'delivery', label: 'Διακίνηση', short: 'Διακίνηση', icon: Truck },
  { id: 'settings', label: 'Ρυθμίσεις', short: 'Ρυθμίσεις', icon: Settings },
];
const inspectionRailEntries = inspectionNavItems.map((item) => ({ id: item.id, title: item.short, icon: item.icon, items: [item] }));

const tabTitles: Record<InspectionTab, string> = {
  registry: 'Μητρώο κωδικών', readiness: 'Πληρότητα και πηγές', inventory: 'Εσωτερικά υπόλοιπα αποθήκης', third_parties: 'Αγαθά σε και από τρίτους',
  new: 'Δημιουργία παραστατικού',
  archive: 'Αρχείο παραστατικών',
  sync: 'Συγχρονισμός παραστατικών μέσω SBZ',
  delivery: 'Διακίνηση',
  settings: 'Ρυθμίσεις παραστατικών',
};

const InspectionModeShell: React.FC = () => {
  const [activeTab, setActiveTab] = useState<InspectionTab>('archive');
  const [filters, setFilters] = useState<InspectionFilters>({ environment: 'prod', dateFrom: '', dateTo: '' });
  const [documentToOpen, setDocumentToOpen] = useState<string | null>(null);
  const snapshotQuery = useInspectionSnapshot(filters);
  const { pendingCount } = useOfflineSync();
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const { data: queriedLegalSettings } = useLegalSettings();
  const legalSettings = queriedLegalSettings || snapshotQuery.data?.tables.legal_settings?.[0]?.settings;
  const { setLegalDocumentToPrint, setProformaToPrint } = usePrint();
  useRealtimeInvalidation();

  useEffect(() => {
    applyInspectionDocumentMetadata();
  }, []);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const issuerName = legalSettings?.issuer?.business_name || legalSettings?.issuer?.name;
  const isProduction = ['new','sync','settings'].includes(activeTab) ? legalSettings?.environment === 'prod' : filters.environment === 'prod';
  const environment = isProduction ? 'Παραγωγή' : 'Δοκιμές';

  return (
    <>
      <LegalOnlyPrintManager />
      <div id="app-container" className="flex h-screen overflow-hidden text-[#060b00] bg-slate-50 font-sans">
        <div className="hidden md:contents">
          <NavRail<InspectionTab>
            entries={inspectionRailEntries}
            activePage={activeTab}
            onNavigate={setActiveTab}
            connection={{ isLocalMode: false, isOnline, isSyncing: false, pendingCount }}
          />
        </div>

        <main className="flex h-full min-w-0 flex-1 flex-col overflow-hidden">
          <header className="shrink-0 px-4 pt-5 md:px-7">
            <div className="mx-auto flex max-w-[1600px] items-end justify-between gap-4">
              <div>
                <h1 className="font-display text-2xl font-bold leading-tight text-slate-900">
                  {tabTitles[activeTab]}
                </h1>
                <p className="mt-0.5 text-sm text-slate-500">
                  Τιμολόγηση χονδρικής μέσω SBZ, πιστωτικά και αρχείο
                </p>
              </div>
              <p className="hidden text-right text-sm md:block">
                <span className="block font-semibold text-slate-800">{issuerName || 'Σύστημα Παραστατικών'}</span>
                <span className="block text-slate-500">SBZ {environment} · {new Date().toLocaleDateString('el-GR', { day: 'numeric', month: 'long', year: 'numeric' })}</span>
              </p>
            </div>
            {/* Phones have no rail: the same sections, sliding sideways. */}
            <nav aria-label="Ενότητες" className="ilios-no-scrollbar -mx-4 mt-3 flex gap-1.5 overflow-x-auto px-4 pb-1 md:hidden">
              {inspectionNavItems.map((item) => (
                <button key={item.id} type="button" aria-current={activeTab === item.id ? 'page' : undefined} onClick={() => setActiveTab(item.id)}
                  className={`h-11 shrink-0 rounded-full px-4 text-sm font-semibold transition-colors ${activeTab === item.id ? 'bg-laurel-600 text-white' : 'bg-white text-slate-700'}`}>{item.short}</button>
              ))}
            </nav>
          </header>

          <div className="flex-1 overflow-y-auto p-4 md:px-7 md:py-5 scroll-smooth">
            <div className="max-w-[1600px] mx-auto animate-in fade-in duration-200">
              <InspectionStatusPanel snapshot={snapshotQuery.data} loading={snapshotQuery.isFetching} error={snapshotQuery.error} pendingCount={pendingCount}
                filters={filters} onFilters={setFilters} onRefresh={() => void snapshotQuery.refetch()} />
              {['registry', 'readiness', 'inventory', 'third_parties'].includes(activeTab) ? (
                snapshotQuery.data ? <InspectionWorkspace tab={activeTab as InspectionExtraTab} snapshot={snapshotQuery.data} onOpenDocument={(id) => { setDocumentToOpen(id); setActiveTab('archive'); }} />
                  : <p className="rounded-2xl bg-white p-5 text-sm text-slate-600">{snapshotQuery.isFetching ? 'Ανάκτηση…' : 'Τα στοιχεία δεν είναι διαθέσιμα. Χρησιμοποιήστε την Ανανέωση στοιχείων.'}</p>
              ) : (
              <Suspense fallback={<IliosLoader withHeader variant="section" detail={tabTitles[activeTab]} />}>
                <LegalDocumentsPage
                  products={[]}
                  presentation="inspection"
                  activeTab={activeTab as LegalTab}
                  inspectionSnapshot={snapshotQuery.data}
                  inspectionSnapshotPending={snapshotQuery.isFetching}
                  initialDocumentId={documentToOpen}
                  onActiveTabChange={setActiveTab}
                  onPrintLegalDocument={setLegalDocumentToPrint}
                  onPrintProforma={setProformaToPrint}
                />
              </Suspense>
              )}
            </div>
          </div>
        </main>
      </div>
    </>
  );
};

export default InspectionModeShell;
