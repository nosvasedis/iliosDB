import React, { Suspense, useCallback, useState, useEffect } from 'react';
import { FilePlus2, PackagePlus, ShieldAlert, UserPlus } from 'lucide-react';
import { isConfigured, isLocalMode } from './lib/supabase';
import { useQueryClient } from '@tanstack/react-query';
import { invalidateAfterOfflineSync } from './lib/syncInvalidation';
import { Product, Order, ProductionBatch, AssemblyPrintData, StageBatchPrintData } from './types';
import { UIProvider, useUI } from './components/UIProvider';
import { AuthProvider, useAuth } from './components/AuthContext';

// API Hooks
import { useProducts } from './hooks/api/useProducts';
import { useMaterials } from './hooks/api/useMaterials';
import { useMolds } from './hooks/api/useMolds';
import { useSettings } from './hooks/api/useSettings';
import { useCollections } from './hooks/api/useCollections';
import { useAllShipmentItems, useAllShipments } from './hooks/api/useOrders';

import AuthScreen, { PendingApprovalScreen } from './components/AuthScreen';
import { calculateBusinessStats } from './utils/businessAnalytics';
import { useIsMobile } from './hooks/useIsMobile';
import { PrintManager } from './components/PrintManager';
import { SETTINGS_TAB_KEY } from './constants';
import PricingScenarioNotice from './components/PricingScenarioNotice';
import { SyncStatusIndicator } from './components/SyncStatusIndicator';
import { LiveActivityFeed } from './components/LiveActivityFeed';
import { useLiveActivity } from './hooks/useLiveActivity';
import { usePrefetchLegalCatalog } from './hooks/api/useInspection';
import { useRealtimeInvalidation } from './hooks/api/useRealtimeInvalidation';
import { lazyWithChunkRecovery } from './lib/chunkLoadRecovery';

import SetupScreen from './components/SetupScreen';
import { PrintProvider, usePrint } from './components/PrintContext';
import { useDeliveryNavBadge } from './hooks/api/useOrderDeliveryPlans';
import { buildPartialOrderFromBatches } from './features/orders';
import { useConnectivityStatus } from './app-shell/useConnectivityStatus';
import { buildAggregatedPrintData } from './features/printing';
import { adminNavAreas, adminSettingsItem } from './surfaces/navConfig';
import type { AdminPage } from './surfaces/pageIds';
import { isInspectionModeActive } from './lib/inspectionMode';
import InspectionModeShell from './components/InspectionModeShell';
import { InspectionModeProvider } from './components/InspectionModeProvider';
import IliosLoader from './components/ui/IliosLoader';
import NavRail from './components/navigation/NavRail';
import { useSearchShortcut } from './components/navigation/useSearchShortcut';
import { useRecentPages } from './features/navigation/useRecentPages';
import { clearOpenRequest, requestOpen } from './features/navigation/openRequest';

const lazyPage = <T extends React.ComponentType<any>>(factory: () => Promise<{ default: T }>) =>
  lazyWithChunkRecovery(factory, import.meta.url);

const MobileApp = lazyPage(() => import('./MobileApp'));
const EmployeeApp = lazyPage(() => import('./components/employee/EmployeeApp'));
const SellerApp = lazyPage(() => import('./components/seller/SellerApp'));
const CommandSearch = lazyPage(() => import('./components/navigation/CommandSearch'));
const Dashboard = lazyPage(() => import('./components/Dashboard'));
const Inventory = lazyPage(() => import('./components/Inventory'));
const ProductRegistry = lazyPage(() => import('./components/ProductRegistry'));
const PricingManager = lazyPage(() => import('./components/PricingManager'));
const SettingsPage = lazyPage(() => import('./components/SettingsPage'));
const MaterialsPage = lazyPage(() => import('./components/MaterialsPage'));
const MoldsPage = lazyPage(() => import('./components/MoldsPage'));
const CollectionsPage = lazyPage(() => import('./components/CollectionsPage'));
const BatchPrintPage = lazyPage(() => import('./components/BatchPrintPage'));
const OrdersPage = lazyPage(() => import('./components/OrdersPage'));
const ProductionPage = lazyPage(() => import('./components/ProductionPage'));
const CustomersPage = lazyPage(() => import('./components/CustomersPage'));
const SuppliersPage = lazyPage(() => import('./components/SuppliersPage'));
const SellersPage = lazyPage(() => import('./components/SellersPage'));
const PriceListPage = lazyPage(() => import('./components/PriceListPage'));
const FinancePage = lazyPage(() => import('./components/finance/FinancePage'));
const OffersPage = lazyPage(() => import('./components/OffersPage'));
const DeliveriesPage = lazyPage(() => import('./components/DeliveriesPage'));
const LegalDocumentsPage = lazyPage(() => import('./components/LegalDocumentsPage'));
const ConsignmentsPage = lazyPage(() => import('./components/consignments/ConsignmentsPage'));
const RepairsPage = lazyPage(() => import('./components/repairs/RepairsPage'));

const adminLoadingDetails: Record<AdminPage, string> = {
  dashboard: 'Πίνακας ελέγχου',
  registry: 'Μητρώο κωδικών',
  inventory: 'Αποθήκη & στοκ',
  pricing: 'Τιμολόγηση',
  settings: 'Ρυθμίσεις',
  resources: 'Υλικά & λάστιχα',
  collections: 'Συλλογές',
  'batch-print': 'Μαζική εκτύπωση',
  orders: 'Παραγγελίες',
  production: 'Παραγωγή',
  consignments: 'Παρακαταθήκες',
  repairs: 'Επισκευές',
  customers: 'Πελάτες',
  suppliers: 'Προμηθευτές',
  sellers: 'Πλασιέ',
  pricelist: 'Τιμοκατάλογος',
  analytics: 'Στατιστικά',
  finance: 'Έσοδα & έξοδα',
  offers: 'Προσφορές',
  deliveries: 'Ημερολόγιο',
  legal: 'Παραστατικά',
};

const ADMIN_PAGES: AdminPage[] = [...adminNavAreas.flatMap((area) => area.items.map((item) => item.id)), 'settings'];
/** Pages that need the cloud database. */
const HIDDEN_IN_LOCAL_MODE = new Set<AdminPage>(['deliveries', 'orders', 'offers', 'production', 'consignments', 'repairs', 'customers', 'suppliers', 'legal']);
const VISIBLE_AREAS = isLocalMode
  ? adminNavAreas
    .map((area) => ({ ...area, items: area.items.filter((item) => !HIDDEN_IN_LOCAL_MODE.has(item.id)) }))
    .filter((area) => area.items.length > 0)
  : adminNavAreas;

function AuthGuard({ children }: { children?: React.ReactNode }) {
  const { session, loading, profile, signOut, refreshProfile } = useAuth();

  if (isLocalMode) return <>{children}</>;

  if (loading) {
    return <IliosLoader variant="screen" detail="Έλεγχος πρόσβασης" />;
  }

  if (!session) return <AuthScreen />;

  // SECURITY FIX: Ensure profile exists before granting access
  if (!profile) {
    return (
      <div className="h-screen w-full flex flex-col items-center justify-center bg-slate-50 text-center p-4">
        <div className="bg-red-50 p-6 rounded-3xl border border-red-100 max-w-md w-full">
          <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-4 text-red-600">
            <ShieldAlert size={32} />
          </div>
          <h2 className="text-xl font-bold text-slate-800 mb-2">Σφάλμα Προφίλ</h2>
          <p className="text-slate-500 mb-6 text-sm">
            {isInspectionModeActive() ? 'Η προβολή παραμένει κλειδωμένη, αλλά δεν ολοκληρώθηκε ο έλεγχος πρόσβασης ή η ασφαλής μετάβαση. Δοκιμάστε Ανανέωση ή έξοδο με Ctrl+Shift+Alt+U και PIN.' : 'Δεν επιβεβαιώθηκαν πληροφορίες προφίλ και κατάστασης συνεδρίας. Παρακαλώ προσπαθήστε ξανά ή επικοινωνήστε με τον διαχειριστή.'}
          </p>
          <div className="flex gap-2 justify-center">
            <button onClick={refreshProfile} className="bg-red-600 text-white px-6 py-2 rounded-xl font-bold hover:bg-red-700 transition-colors text-sm shadow-md">
              Ανανέωση
            </button>
            <button onClick={signOut} className="bg-white border border-slate-200 text-slate-700 px-6 py-2 rounded-xl font-bold hover:bg-slate-50 transition-colors text-sm">
              Αποσύνδεση
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!profile.is_approved) return <PendingApprovalScreen onLogout={signOut} />;

  return <>{children}</>;
}


function AppContent() {
  const { profile } = useAuth();

  if (isInspectionModeActive()) {
    return profile?.role === 'admin' ? <InspectionModeShell />
      : <div className="flex h-screen items-center justify-center bg-slate-50 p-6 text-center font-bold">Η προβολή ελέγχου παραμένει ενεργή σε αυτόν τον browser. Απαιτείται σύνδεση εγκεκριμένου διαχειριστή.</div>;
  }

  return <ErpAppContent />;
}

function ErpAppContent() {
  const isMobile = useIsMobile();
  const [activePage, setActivePage] = useState<AdminPage>('dashboard');
  const [searchOpen, setSearchOpen] = useState(false);
  const closeSearch = useCallback(() => setSearchOpen(false), []);
  // The analysis opens from the dashboard and belongs to the finance page.
  const navPage: AdminPage = activePage === 'analytics' ? 'finance' : activePage;
  const recentPages = useRecentPages('ilios-recent-pages:admin', navPage, ADMIN_PAGES);

  const queryClient = useQueryClient();
  const { showToast } = useUI();
  const { signOut, profile } = useAuth();
  const isStore = profile?.role === 'user';
  const usesDesktopNav = !isMobile && (profile?.role === 'admin' || (isLocalMode && !profile));
  useSearchShortcut(() => setSearchOpen(true), usesDesktopNav);
  const loadAdminOrderData = profile?.role === 'admin' || (isLocalMode && !profile);
  const { badgeCount: deliveryBadgeCount } = useDeliveryNavBadge(loadAdminOrderData);
  const { notifications: liveNotifications, dismiss: dismissLiveNotification } = useLiveActivity(!isStore);
  useRealtimeInvalidation(profile?.role === 'seller' ? 'seller' : isStore ? 'store' : 'erp');
  usePrefetchLegalCatalog(profile?.role === 'admin');

  const {
    setPrintItems, setOrderToPrint, setOrdersToPrint, setRemainingOrderToPrint, setShipmentToPrint, setShipmentsToPrint, setOfferToPrint,
    setAggregatedPrintData, setPreparationPrintData,
    setTechnicianPrintData, setAssemblyPrintData, setPriceListPrintData, setAnalyticsPrintData,
    setSkuSalesPrintData,
    setOrderAnalyticsData, setSupplierOrderToPrint, setStageBatchPrintData, setLegalDocumentToPrint, setProformaToPrint,
    printItems, orderToPrint, ordersToPrint, remainingOrderToPrint, shipmentToPrint, shipmentsToPrint, offerToPrint, aggregatedPrintData, preparationPrintData, technicianPrintData, assemblyPrintData, priceListPrintData, analyticsPrintData, skuSalesPrintData, orderAnalyticsData, supplierOrderToPrint, stageBatchPrintData, legalDocumentToPrint, proformaToPrint
  } = usePrint() || {}; // Handled gracefully if error

  const {
    isOnline,
    isSyncing,
    pendingItems,
    pendingCount,
    refreshQueue,
    triggerSync,
  } = useConnectivityStatus({
    onSyncCompleted: async (result) => {
      if (result.syncedCount > 0 && result.remainingCount === 0) {
        showToast(`Συγχρονίστηκαν ${result.syncedCount} αλλαγές!`, 'success');
        await invalidateAfterOfflineSync(queryClient, result.syncedTables);
      } else if (result.syncedCount > 0 && result.remainingCount > 0) {
        showToast(`Συγχρονίστηκαν ${result.syncedCount} αλλαγές, αλλά ${result.remainingCount} παραμένουν εκκρεμείς.`, 'info');
        await invalidateAfterOfflineSync(queryClient, result.syncedTables);
      } else if (!result.wasQueueEmpty && result.remainingCount > 0) {
        showToast(`Ο συγχρονισμός ολοκληρώθηκε με εκκρεμότητες. Απομένουν ${result.remainingCount} αλλαγές στην ουρά.`, 'info');
        await invalidateAfterOfflineSync(queryClient, result.syncedTables);
      }
    },
  });

  const [batchPrintSkus, setBatchPrintSkus] = useState('');
  const [resourceTab, setResourceTab] = useState<'materials' | 'molds'>('materials');
  const [photoCatalogPrintData, setPhotoCatalogPrintData] = useState<Product[] | null>(null);
  const [pendingDeliveryOrderId, setPendingDeliveryOrderId] = useState<string | null>(null);

  useEffect(() => {
    if (isLocalMode) return;

    const handleSyncError = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      showToast(detail.message || 'Σφάλμα συγχρονισμού. Το στοιχείο απορρίφθηκε.', 'error');
      void refreshQueue();
    };
    window.addEventListener('ilios-sync-error', handleSyncError);

    return () => {
      window.removeEventListener('ilios-sync-error', handleSyncError);
    };
  }, [refreshQueue, showToast]);

  const shouldLoadErpData = profile?.role !== 'seller';
  const { data: settings, isLoading: loadingSettings } = useSettings({ enabled: shouldLoadErpData });
  const { data: materials, isLoading: loadingMaterials } = useMaterials({ enabled: shouldLoadErpData });
  const { data: molds, isLoading: loadingMolds } = useMolds({ enabled: shouldLoadErpData });
  const { data: products, isLoading: loadingProducts } = useProducts({ enabled: shouldLoadErpData });
  const { data: collections, isLoading: loadingCollections } = useCollections({ enabled: shouldLoadErpData });
  const { data: allShipments } = useAllShipments({ enabled: loadAdminOrderData });
  const { data: allShipmentItems } = useAllShipmentItems({ enabled: loadAdminOrderData });
  const shellConnectivity = { isOnline, isSyncing, pendingCount, triggerSync };



  // Seller mode uses its own lightweight catalog queries, so do not block it on
  // the full ERP graph needed by admin/employee screens.
  if (profile?.role === 'seller') {
    return (
      <Suspense fallback={<IliosLoader variant="screen" detail="Άνοιγμα χώρου πλασιέ" />}>
        <SellerApp connectivity={shellConnectivity} />
      </Suspense>
    );
  }

  if (loadingSettings || loadingMaterials || loadingMolds || loadingProducts || loadingCollections) {
    return <IliosLoader variant="screen" detail="Συγχρονισμός δεδομένων" />;
  }
  if (!settings || !products || !materials || !molds || !collections) return null;

  // ROLE-BASED ROUTING
  // 1. Store Clerk ('user') -> Employee App
  if (profile?.role === 'user') {
    return (
      <Suspense fallback={<IliosLoader variant="screen" detail="Άνοιγμα εργαστηρίου" />}>
        <>
          <PrintManager
            settings={settings}
            products={products}
            materials={materials}
            molds={molds}
            printItems={printItems}
            orderToPrint={null}
            ordersToPrint={null}
            remainingOrderToPrint={null}
            shipmentToPrint={null}
            shipmentsToPrint={null}
            offerToPrint={null}
            supplierOrderToPrint={null}
            aggregatedPrintData={null}
            preparationPrintData={null}
            technicianPrintData={null}
            assemblyPrintData={null}
            priceListPrintData={priceListPrintData}
            analyticsPrintData={null}
            skuSalesPrintData={null}
            orderAnalyticsData={null}
            photoCatalogPrintData={photoCatalogPrintData}
            stageBatchPrintData={null}
            legalDocumentToPrint={null}
            proformaToPrint={null}
            setPrintItems={setPrintItems}
            setOrderToPrint={setOrderToPrint}
            setOrdersToPrint={setOrdersToPrint}
            setRemainingOrderToPrint={setRemainingOrderToPrint}
            setShipmentToPrint={setShipmentToPrint}
            setShipmentsToPrint={setShipmentsToPrint}
            setOfferToPrint={setOfferToPrint}
            setSupplierOrderToPrint={setSupplierOrderToPrint}
            setAggregatedPrintData={setAggregatedPrintData}
            setPreparationPrintData={setPreparationPrintData}
            setTechnicianPrintData={setTechnicianPrintData}
            setAssemblyPrintData={setAssemblyPrintData}
            setPriceListPrintData={setPriceListPrintData}
            setAnalyticsPrintData={setAnalyticsPrintData}
            setSkuSalesPrintData={setSkuSalesPrintData}
            setOrderAnalyticsData={setOrderAnalyticsData}
            setPhotoCatalogPrintData={setPhotoCatalogPrintData}
            setStageBatchPrintData={setStageBatchPrintData}
            setLegalDocumentToPrint={setLegalDocumentToPrint}
            setProformaToPrint={setProformaToPrint}
          />
          <EmployeeApp setPrintItems={setPrintItems} connectivity={shellConnectivity} />
        </>
      </Suspense>
    );
  }

  // 2. Admin Logic
  if (profile?.role === 'admin') {
    if (isMobile) {
      return (
        <Suspense fallback={<IliosLoader variant="screen" detail="Άνοιγμα mobile εργαστηρίου" />}>
          <MobileApp
            isOnline={isOnline}
            isSyncing={isSyncing}
            pendingItemsCount={pendingCount}
          />
        </Suspense>
      );
    }

    // Desktop Admin is handled below
  } else {
    // Fallback for unknown role or error state (should be caught by AuthGuard, but safety first)
    if (!isLocalMode) {
      return (
        <div className="h-screen flex items-center justify-center bg-slate-50">
          <div className="text-center">
            <h2 className="text-xl font-bold text-red-600 mb-2">Μη εξουσιοδοτημένη πρόσβαση</h2>
            <p className="text-slate-500 mb-4">Ο ρόλος σας ({profile?.role}) δεν αναγνωρίζεται.</p>
            <button onClick={() => signOut()} className="underline">Αποσύνδεση</button>
          </div>
        </div>
      );
    }
  }

  const handleNav = (page: AdminPage) => {
    clearOpenRequest();
    setActivePage(page);
  };
  const openOn = (page: AdminPage, request: Parameters<typeof requestOpen>[0]) => {
    handleNav(page);
    requestOpen(request);
  };

  const handlePrintAggregated = (batches: ProductionBatch[], orderDetails?: { orderId: string, customerName: string }) => {
    const aggregatedData = buildAggregatedPrintData(batches, products, materials, settings, {
      splitImportedBatches: true,
      orderId: orderDetails?.orderId,
      customerName: orderDetails?.customerName,
    });
    if (aggregatedData) {
      setAggregatedPrintData(aggregatedData);
    }
  };

  const handlePrintPreparation = (batches: ProductionBatch[]) => {
    setPreparationPrintData({ batches });
  };

  const handlePrintTechnician = (batches: ProductionBatch[]) => {
    setTechnicianPrintData({ batches });
  };

  const handlePrintAssembly = (data: AssemblyPrintData) => {
    setAssemblyPrintData(data);
  };

  const handlePrintStageBatches = (data: StageBatchPrintData) => {
    setStageBatchPrintData(data);
  };

  const handlePrintOrderAnalytics = (order: Order) => {
    if (!products || !materials || !settings) return;
    if (!allShipments || !allShipmentItems) {
      showToast('Τα στοιχεία αποστολών φορτώνονται ακόμη. Δοκιμάστε ξανά σε λίγο.', 'info');
      return;
    }

    const orderShipments = allShipments.filter((shipment) => shipment.order_id === order.id);
    const orderShipmentIds = new Set(orderShipments.map((shipment) => shipment.id));
    const orderShipmentItems = allShipmentItems.filter((item) => orderShipmentIds.has(item.shipment_id));
    const stats = calculateBusinessStats([order], products, materials, settings, {
      shipments: orderShipments,
      shipmentItems: orderShipmentItems,
      collections,
      period: { mode: 'all_time' },
    });

    if (stats) {
      // Use the specific Order Analytics Component
      setOrderAnalyticsData({ stats, order });
    } else {
      showToast("Δεν ήταν δυνατός ο υπολογισμός των οικονομικών στοιχείων.", "error");
    }
  };

  // DESKTOP RENDERING (ADMIN)
  // This part runs only if role is 'admin' and !isMobile, or if isLocalMode is true
  const handleLogout = () => { localStorage.removeItem('ILIOS_LOCAL_MODE'); signOut(); };

  const adminPageRegistry: Record<AdminPage, React.ReactNode> = {
    dashboard: <Dashboard products={products} settings={settings} onNavigate={handleNav} onOpen={openOn} />,
    registry: <ProductRegistry setPrintItems={setPrintItems} />,
    inventory: <Inventory products={products} onOpenConsignments={() => handleNav('consignments')} />,
    pricing: <PricingManager products={products} settings={settings} materials={materials} />,
    settings: <SettingsPage />,
    resources: (
      <div className="space-y-6">
        {resourceTab === 'materials' && (
          <MaterialsPage settings={settings} products={products} skuDetails={{ collections, molds, setPrintItems }}
            resourceTab={resourceTab} onResourceTabChange={setResourceTab} />
        )}
        {resourceTab === 'molds' && <MoldsPage products={products} resourceTab={resourceTab} onResourceTabChange={setResourceTab} />}
      </div>
    ),
    collections: <CollectionsPage products={products} onPrint={(data) => setPriceListPrintData(data)} />,
    'batch-print': <BatchPrintPage allProducts={products} allCollections={collections} setPrintItems={setPrintItems} skusText={batchPrintSkus} setSkusText={setBatchPrintSkus} onPrintPhotoCatalog={setPhotoCatalogPrintData} />,
    orders: <OrdersPage products={products} onPrintOrder={setOrderToPrint} onPrintOrders={setOrdersToPrint} onPrintRemainingOrder={setRemainingOrderToPrint} onPrintShipment={setShipmentToPrint} materials={materials} onPrintAggregated={handlePrintAggregated} onPrintPreparation={handlePrintPreparation} onPrintTechnician={handlePrintTechnician} onPrintLabels={setPrintItems} onPrintAnalytics={handlePrintOrderAnalytics} onOpenDeliveries={(order) => {
      setPendingDeliveryOrderId(order.id);
      handleNav('deliveries');
    }} onPrintPartialOrder={(order, batches) => {
      setOrderToPrint(buildPartialOrderFromBatches(order, batches));
    }} />,
    production: <ProductionPage products={products} materials={materials} molds={molds} onPrintAggregated={handlePrintAggregated} onPrintPreparation={handlePrintPreparation} onPrintTechnician={handlePrintTechnician} onPrintAssembly={handlePrintAssembly} onPrintLabels={setPrintItems} onPrintStageBatches={handlePrintStageBatches} />,
    consignments: <ConsignmentsPage />,
    repairs: <RepairsPage />,
    customers: <CustomersPage onPrintOrder={setOrderToPrint} />,
    suppliers: <SuppliersPage />,
    sellers: <SellersPage />,
    pricelist: <PriceListPage products={products} collections={collections} onPrint={(data) => setPriceListPrintData(data)} />,
    analytics: <FinancePage key="finance-analytics" initialTab="analytics" products={products} settings={settings} onNavigate={handleNav} onPrintAnalytics={(data) => setAnalyticsPrintData({ ...data, title: 'Οικονομική Ανάλυση' })} />,
    finance: <FinancePage products={products} settings={settings} onNavigate={handleNav} onPrintAnalytics={(data) => setAnalyticsPrintData({ ...data, title: 'Οικονομική Ανάλυση' })} />,
    offers: <OffersPage products={products} materials={materials} settings={settings} collections={collections} onPrintOffer={setOfferToPrint} />,
    deliveries: <DeliveriesPage pendingOrderId={pendingDeliveryOrderId} onConsumePendingOrderId={() => setPendingDeliveryOrderId(null)} onOpenOrder={() => handleNav('orders')} />,
    legal: <LegalDocumentsPage products={products} materials={materials} onPrintLegalDocument={setLegalDocumentToPrint} onPrintProforma={setProformaToPrint} />,
  };

  return (
    <>
      <SyncStatusIndicator pendingItems={pendingItems} isOnline={isOnline} isSyncing={isSyncing} />
      <LiveActivityFeed notifications={liveNotifications} onDismiss={dismissLiveNotification} />
      {activePage !== 'settings' && <PricingScenarioNotice settings={settings} onOpenSettings={() => { localStorage.setItem(SETTINGS_TAB_KEY, 'pricing'); handleNav('settings'); }} />}

      <PrintManager
        settings={settings}
        products={products}
        materials={materials}
        molds={molds}
        printItems={printItems}
        orderToPrint={orderToPrint}
        ordersToPrint={ordersToPrint}
        remainingOrderToPrint={remainingOrderToPrint}
        shipmentToPrint={shipmentToPrint}
        shipmentsToPrint={shipmentsToPrint}
        offerToPrint={offerToPrint}
        supplierOrderToPrint={supplierOrderToPrint}
        aggregatedPrintData={aggregatedPrintData}
        preparationPrintData={preparationPrintData}
        technicianPrintData={technicianPrintData}
        assemblyPrintData={assemblyPrintData}
        priceListPrintData={priceListPrintData}
        analyticsPrintData={analyticsPrintData}
        skuSalesPrintData={skuSalesPrintData}
        orderAnalyticsData={orderAnalyticsData}
        photoCatalogPrintData={photoCatalogPrintData}
        stageBatchPrintData={stageBatchPrintData}
        legalDocumentToPrint={legalDocumentToPrint}
        proformaToPrint={proformaToPrint}
        setPrintItems={setPrintItems}
        setOrderToPrint={setOrderToPrint}
        setOrdersToPrint={setOrdersToPrint}
        setRemainingOrderToPrint={setRemainingOrderToPrint}
        setShipmentToPrint={setShipmentToPrint}
        setShipmentsToPrint={setShipmentsToPrint}
        setOfferToPrint={setOfferToPrint}
        setSupplierOrderToPrint={setSupplierOrderToPrint}
        setAggregatedPrintData={setAggregatedPrintData}
        setPreparationPrintData={setPreparationPrintData}
        setTechnicianPrintData={setTechnicianPrintData}
        setAssemblyPrintData={setAssemblyPrintData}
        setPriceListPrintData={setPriceListPrintData}
        setAnalyticsPrintData={setAnalyticsPrintData}
        setSkuSalesPrintData={setSkuSalesPrintData}
        setOrderAnalyticsData={setOrderAnalyticsData}
        setPhotoCatalogPrintData={setPhotoCatalogPrintData}
        setStageBatchPrintData={setStageBatchPrintData}
        setLegalDocumentToPrint={setLegalDocumentToPrint}
        setProformaToPrint={setProformaToPrint}
      />

      {searchOpen && (
        <Suspense fallback={null}>
          <CommandSearch
            areas={VISIBLE_AREAS}
            extraPages={[adminSettingsItem]}
            recentPages={recentPages}
            activePage={navPage}
            products={products}
            actions={[
              ...(isLocalMode ? [] : [
                { id: 'new-order', label: 'Νέα παραγγελία', icon: FilePlus2, keywords: 'δημιουργια', run: () => openOn('orders', { kind: 'new-order' as const }) },
                { id: 'new-offer', label: 'Νέα προσφορά', icon: FilePlus2, keywords: 'δημιουργια', run: () => openOn('offers', { kind: 'new-offer' as const }) },
                { id: 'new-customer', label: 'Νέος πελάτης', icon: UserPlus, keywords: 'δημιουργια', run: () => openOn('customers', { kind: 'new-customer' as const }) },
              ]),
              { id: 'new-product', label: 'Νέο προϊόν', icon: PackagePlus, keywords: 'δημιουργια κωδικος', run: () => openOn('registry', { kind: 'new-product' }) },
            ]}
            onNavigate={handleNav}
            onOpenOrder={isLocalMode ? undefined : (id: string) => openOn('orders', { kind: 'order', id })}
            onOpenCustomer={isLocalMode ? undefined : (id: string) => openOn('customers', { kind: 'customer', id })}
            onOpenProduct={(product: Product) => openOn('registry', { kind: 'product', sku: product.sku })}
            onClose={closeSearch}
          />
        </Suspense>
      )}

      <div id="app-container" className="flex h-screen overflow-hidden text-[#060b00] bg-slate-50 font-sans">
        <NavRail
          entries={VISIBLE_AREAS}
          activePage={navPage}
          onNavigate={handleNav}
          recentPages={recentPages}
          badges={{ deliveries: deliveryBadgeCount }}
          onSearch={() => setSearchOpen(true)}
          settingsItem={adminSettingsItem}
          account={{ name: profile?.full_name || 'Διαχειριστής', workspace: 'Διαχείριση', onLogout: handleLogout }}
          connection={{ isLocalMode, isOnline, isSyncing, pendingCount }}
          dockStorageKey="ilios-nav-pages-docked"
        />
        <main className="flex h-full min-w-0 flex-1 flex-col overflow-hidden">
          <div className={`flex-1 p-4 md:px-7 md:py-6 relative scroll-smooth ${activePage === 'production' ? 'min-h-0 overflow-hidden' : 'overflow-y-auto'}`}>
            <div className={`max-w-[1600px] mx-auto ${activePage === 'production' ? 'flex h-full min-h-0 flex-col' : ''}`} key={activePage}>
              <Suspense fallback={<IliosLoader withHeader variant="section" detail={adminLoadingDetails[activePage]} />}>
              <div className={`animate-in fade-in slide-in-from-bottom-3 duration-400 ${activePage === 'production' ? 'flex min-h-0 h-full flex-col' : ''}`}>
              {adminPageRegistry[activePage]}
              </div>
              </Suspense>
            </div>
          </div>
        </main>
      </div>
    </>
  );
}

export default function App() {
  if (!isConfigured) {
    return (
      <UIProvider>
        <SetupScreen />
      </UIProvider>
    );
  }
  return (
    <AuthProvider>
      <InspectionModeProvider>
        <AuthGuard>
          <PrintProvider>
            <AppContent />
          </PrintProvider>
        </AuthGuard>
      </InspectionModeProvider>
    </AuthProvider>
  );
}
