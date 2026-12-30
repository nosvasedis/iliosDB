import { SETTINGS_TAB_KEY } from './constants';
import React, { Suspense, useCallback, useState } from 'react';
import { FilePlus2, LayoutGrid, Search, UserPlus } from 'lucide-react';
import MobileLayout from './components/mobile/MobileLayout';
import PricingScenarioNotice from './components/PricingScenarioNotice';
import { PrintManager } from './components/PrintManager';
import { lazyWithChunkRecovery } from './lib/chunkLoadRecovery';
import { buildAggregatedPrintData } from './features/printing';
import { buildPartialOrderFromBatches } from './features/orders';
import { calculateBusinessStats } from './utils/businessAnalytics';
import type { SkuSalesPrintData } from './features/dashboard/skuSalesPrint';
import type { MobileAdminPage } from './surfaces/pageIds';
import { adminSettingsItem, mobileAdminDockItems, mobileAdminNavAreas, type SurfaceNavItem } from './surfaces/navConfig';
import { clearOpenRequest, requestOpen } from './features/navigation/openRequest';
import { useRecentPages } from './features/navigation/useRecentPages';
import { useDeliveryNavBadge } from './hooks/api/useOrderDeliveryPlans';
import { useAuth } from './components/AuthContext';
import PhoneMenuSheet from './components/navigation/PhoneMenuSheet';
import { useSearchShortcut } from './components/navigation/useSearchShortcut';
import {
  AggregatedData,
  AssemblyPrintData,
  Offer,
  Order,
  OrderShipment,
  OrderShipmentItem,
  Product,
  ProductVariant,
  ProductionBatch,
  StageBatchPrintData,
  SupplierOrder,
  LegalDocument,
  LegalDocumentLine,
  ProformaDocument,
  ProformaDocumentLine,
} from './types';
import { useMaterials } from './hooks/api/useMaterials';
import { useMolds } from './hooks/api/useMolds';
import { useProducts } from './hooks/api/useProducts';
import { useSettings } from './hooks/api/useSettings';
import { useWarehouses } from './hooks/api/useWarehouses';
import { PriceListPrintData } from './components/PriceListPrintView';
import { useAllShipmentItems, useAllShipments } from './hooks/api/useOrders';
import IliosLoader from './components/ui/IliosLoader';

const lazyMobilePage = <T extends React.ComponentType<any>>(factory: () => Promise<{ default: T }>) =>
  lazyWithChunkRecovery(factory, import.meta.url);

const MobileDashboard = lazyMobilePage(() => import('./components/mobile/MobileDashboard'));
const CommandSearch = lazyMobilePage(() => import('./components/navigation/CommandSearch'));
const MobileOrders = lazyMobilePage(() => import('./components/mobile/MobileOrders'));
const MobileOrderBuilder = lazyMobilePage(() => import('./components/mobile/MobileOrderBuilder'));
const MobileProduction = lazyMobilePage(() => import('./components/mobile/MobileProduction'));
const MobileInventory = lazyMobilePage(() => import('./components/mobile/MobileInventory'));
const MobileProductDetails = lazyMobilePage(() => import('./components/mobile/MobileProductDetails'));
const MobileResources = lazyMobilePage(() => import('./components/mobile/MobileResources'));
const MobileCustomers = lazyMobilePage(() => import('./components/mobile/MobileCustomers'));
const MobileRegistry = lazyMobilePage(() => import('./components/mobile/MobileRegistry'));
const MobileSettings = lazyMobilePage(() => import('./components/mobile/MobileSettings'));
const MobilePricing = lazyMobilePage(() => import('./components/mobile/MobilePricing'));
const MobileBatchPrint = lazyMobilePage(() => import('./components/mobile/MobileBatchPrint'));
const MobileCollections = lazyMobilePage(() => import('./components/mobile/MobileCollections'));
const MobilePriceList = lazyMobilePage(() => import('./components/mobile/MobilePriceList'));
const MobileOffers = lazyMobilePage(() => import('./components/mobile/MobileOffers'));
const MobileDeliveries = lazyMobilePage(() => import('./components/mobile/MobileDeliveries'));
const MobileAnalytics = lazyMobilePage(() => import('./components/mobile/MobileAnalytics'));
const MobileSellers = lazyMobilePage(() => import('./components/mobile/MobileSellersPage'));
const MobileFinance = lazyMobilePage(() => import('./components/finance/MobileFinance'));
const LegalDocumentsPage = lazyMobilePage(() => import('./components/LegalDocumentsPage'));
const ConsignmentsPage = lazyMobilePage(() => import('./components/consignments/ConsignmentsPage'));
const RepairsPage = lazyMobilePage(() => import('./components/repairs/RepairsPage'));

const mobileLoadingDetails: Record<MobileAdminPage, string> = {
  dashboard: 'Αρχική',
  orders: 'Παραγγελίες',
  'order-builder': 'Νέα παραγγελία',
  deliveries: 'Παραδόσεις',
  production: 'Παραγωγή',
  consignments: 'Παρακαταθήκες',
  repairs: 'Επισκευές',
  inventory: 'Αποθήκη',
  registry: 'Μητρώο',
  settings: 'Ρυθμίσεις',
  resources: 'Υλικά & λάστιχα',
  customers: 'Πελάτες',
  suppliers: 'Προμηθευτές',
  finance: 'Έσοδα & έξοδα',
  sellers: 'Πλασιέ',
  pricing: 'Τιμολόγηση',
  'batch-print': 'Μαζική εκτύπωση',
  collections: 'Συλλογές',
  pricelist: 'Τιμοκατάλογος',
  offers: 'Προσφορές',
  analytics: 'Στατιστικά',
  legal: 'Παραστατικά',
};

const SETTINGS_ITEM = adminSettingsItem as SurfaceNavItem<MobileAdminPage>;
const MENU_PAGES: MobileAdminPage[] = [...mobileAdminNavAreas.flatMap((area) => area.items.map((item) => item.id)), 'settings'];

interface MobileAppProps {
  isOnline?: boolean;
  isSyncing?: boolean;
  pendingItemsCount?: number;
}

export default function MobileApp({ isOnline = true, isSyncing = false, pendingItemsCount = 0 }: MobileAppProps) {
  const [activePage, setActivePage] = useState<MobileAdminPage>('dashboard');
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [selectedVariantSuffix, setSelectedVariantSuffix] = useState<string | undefined>(undefined);
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);
  const [pendingDeliveryOrderId, setPendingDeliveryOrderId] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const { signOut } = useAuth();
  const { badgeCount: deliveryBadge } = useDeliveryNavBadge();
  const recentPages = useRecentPages('ilios-recent-pages:phone', activePage, MENU_PAGES);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  const closeSearch = useCallback(() => setSearchOpen(false), []);
  useSearchShortcut(() => { setMenuOpen(false); setSearchOpen(true); }, activePage !== 'order-builder');
  const handleNavigate = useCallback((page: string) => {
    clearOpenRequest();
    // From the menu or the home screen the builder always starts empty.
    if (page === 'order-builder') setEditingOrder(null);
    setActivePage(page as MobileAdminPage);
  }, []);

  const handleProductSelect = useCallback((product: Product, variantSuffix?: string) => {
    setSelectedProduct(product);
    setSelectedVariantSuffix(variantSuffix);
  }, []);

  const [priceListPrintData, setPriceListPrintData] = useState<PriceListPrintData | null>(null);
  const [orderToPrint, setOrderToPrint] = useState<Order | null>(null);
  const [ordersToPrint, setOrdersToPrint] = useState<Order[] | null>(null);
  const [remainingOrderToPrint, setRemainingOrderToPrint] = useState<Order | null>(null);
  const [shipmentToPrint, setShipmentToPrint] = useState<{ order: Order; shipment: OrderShipment; shipmentItems: OrderShipmentItem[] } | null>(null);
  const [shipmentsToPrint, setShipmentsToPrint] = useState<Array<{ order: Order; shipment: OrderShipment; shipmentItems: OrderShipmentItem[] }> | null>(null);
  const [offerToPrint, setOfferToPrint] = useState<Offer | null>(null);
  const [aggregatedPrintData, setAggregatedPrintData] = useState<AggregatedData | null>(null);
  const [preparationPrintData, setPreparationPrintData] = useState<{ batches: ProductionBatch[] } | null>(null);
  const [technicianPrintData, setTechnicianPrintData] = useState<{ batches: ProductionBatch[] } | null>(null);
  const [assemblyPrintData, setAssemblyPrintData] = useState<AssemblyPrintData | null>(null);
  const [analyticsPrintData, setAnalyticsPrintData] = useState<any | null>(null);
  const [skuSalesPrintData, setSkuSalesPrintData] = useState<SkuSalesPrintData | null>(null);
  const [orderAnalyticsData, setOrderAnalyticsData] = useState<{ stats: any; order: Order } | null>(null);
  const [photoCatalogPrintData, setPhotoCatalogPrintData] = useState<Product[] | null>(null);
  const [stageBatchPrintData, setStageBatchPrintData] = useState<StageBatchPrintData | null>(null);
  const [legalDocumentToPrint, setLegalDocumentToPrint] = useState<{ document: LegalDocument; lines: LegalDocumentLine[] } | null>(null);
  const [proformaToPrint, setProformaToPrint] = useState<{ document: ProformaDocument; lines: ProformaDocumentLine[] } | null>(null);
  const [printItems, setPrintItems] = useState<{ product: Product; variant?: ProductVariant; quantity: number; size?: string; format?: 'standard' | 'simple' | 'retail' }[]>([]);
  const [supplierOrderToPrint, setSupplierOrderToPrint] = useState<SupplierOrder | null>(null);

  const { data: settings } = useSettings();
  const { data: products } = useProducts();
  const { data: warehouses } = useWarehouses();
  const { data: materials } = useMaterials();
  const { data: molds } = useMolds();
  const { data: allShipments } = useAllShipments();
  const { data: allShipmentItems } = useAllShipmentItems();

  const handlePrintAggregated = (batches: ProductionBatch[], orderDetails?: { orderId: string; customerName: string }) => {
    const aggregatedData = buildAggregatedPrintData(batches, products, materials, settings, {
      orderId: orderDetails?.orderId,
      customerName: orderDetails?.customerName,
    });
    if (aggregatedData) setAggregatedPrintData(aggregatedData);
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
    if (!allShipments || !allShipmentItems) return;
    const orderShipments = allShipments.filter((shipment) => shipment.order_id === order.id);
    const orderShipmentIds = new Set(orderShipments.map((shipment) => shipment.id));
    const orderShipmentItems = allShipmentItems.filter((item) => orderShipmentIds.has(item.shipment_id));
    const stats = calculateBusinessStats([order], products, materials, settings, {
      shipments: orderShipments,
      shipmentItems: orderShipmentItems,
      period: { mode: 'all_time' },
    });
    if (stats) {
      setOrderAnalyticsData({ stats, order });
    }
  };

  if (!settings || !products || !warehouses || !materials || !molds) {
    return <IliosLoader variant="screen" detail="Συγχρονισμός mobile δεδομένων" />;
  }

  const handleEditOrder = (order: Order) => {
    setEditingOrder(order);
    setActivePage('order-builder');
  };

  const handleCreateOrder = () => {
    setEditingOrder(null);
    setActivePage('order-builder');
  };

  const pageRegistry: Record<MobileAdminPage, React.ReactNode> = {
    dashboard: <MobileDashboard products={products} settings={settings} onNavigate={handleNavigate} onOpen={(page, request) => { handleNavigate(page); requestOpen(request); }} />,
    orders: (
      <MobileOrders
        onCreate={handleCreateOrder}
        onEdit={handleEditOrder}
        onPrint={setOrderToPrint}
        onPrintOrders={setOrdersToPrint}
        onPrintRemainingOrder={setRemainingOrderToPrint}
        onPrintShipment={setShipmentToPrint}
        onPrintShipments={setShipmentsToPrint}
        onPrintLabels={setPrintItems}
        onPrintAggregated={handlePrintAggregated}
        onPrintPreparation={handlePrintPreparation}
        onPrintTechnician={handlePrintTechnician}
        onPrintAnalytics={handlePrintOrderAnalytics}
        onPrintPartialOrder={(order, selectedBatches) => {
          setOrderToPrint(buildPartialOrderFromBatches(order, selectedBatches));
        }}
        products={products}
        onOpenDeliveries={(order) => {
          setPendingDeliveryOrderId(order.id);
          setActivePage('deliveries');
        }}
      />
    ),
    'order-builder': <MobileOrderBuilder onBack={() => { setActivePage('orders'); setEditingOrder(null); }} initialOrder={editingOrder} products={products} />,
    deliveries: <MobileDeliveries pendingOrderId={pendingDeliveryOrderId} onConsumePendingOrderId={() => setPendingDeliveryOrderId(null)} onOpenOrder={() => setActivePage('orders')} />,
    production: (
      <MobileProduction
        allProducts={products}
        onPrintAggregated={handlePrintAggregated}
        onPrintPreparation={handlePrintPreparation}
        onPrintTechnician={handlePrintTechnician}
        onPrintAssembly={handlePrintAssembly}
        onPrintStageBatches={handlePrintStageBatches}
        onPrintLabels={setPrintItems}
      />
    ),
    consignments: <ConsignmentsPage />,
    repairs: <RepairsPage />,
    inventory: <MobileInventory products={products} onProductSelect={handleProductSelect} onOpenConsignments={() => setActivePage('consignments')} />,
    registry: <MobileRegistry products={products} molds={molds} onProductSelect={handleProductSelect} />,
    settings: <MobileSettings />,
    resources: <MobileResources products={products} onOpenProduct={handleProductSelect} />,
    customers: <MobileCustomers mode="customers" />,
    suppliers: <MobileCustomers mode="suppliers" onPrintSupplierOrder={setSupplierOrderToPrint} />,
    pricing: <MobilePricing />,
    'batch-print': <MobileBatchPrint onPrintLabels={setPrintItems} onPrintPhotoCatalog={setPhotoCatalogPrintData} />,
    collections: <MobileCollections />,
    pricelist: <MobilePriceList onPrint={setPriceListPrintData} />,
    offers: <MobileOffers onPrintOffer={setOfferToPrint} />,
    analytics: <MobileAnalytics products={products} onPrint={(data) => setAnalyticsPrintData({ ...data, title: 'Οικονομική Ανάλυση' })} />,
    legal: <div className="px-4 pb-6 pt-[max(0.75rem,env(safe-area-inset-top,0px))]"><LegalDocumentsPage products={products} materials={materials} onPrintLegalDocument={setLegalDocumentToPrint} onPrintProforma={setProformaToPrint} /></div>,
    sellers: <MobileSellers />,
    finance: <MobileFinance products={products} settings={settings} onOpenAnalytics={() => setActivePage('analytics')} />,
  };

  return (
    <>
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

      <MobileLayout
        activePage={activePage}
        isOnline={isOnline}
        isSyncing={isSyncing}
        pendingCount={pendingItemsCount}
        dockItems={[
          ...mobileAdminDockItems.map((item) => ({
            id: item.id, label: item.label, icon: item.icon, active: activePage === item.id, onSelect: () => handleNavigate(item.id),
          })),
          {
            id: 'menu', label: 'Μενού', icon: LayoutGrid, opensWindow: true, badge: deliveryBadge,
            active: !mobileAdminDockItems.some((item) => item.id === activePage), onSelect: () => setMenuOpen(true),
          },
        ]}
        dockAction={{ label: 'Αναζήτηση παντού', icon: Search, tone: 'find', onSelect: () => setSearchOpen(true) }}
      >
        <Suspense fallback={<IliosLoader withHeader variant="section" detail={mobileLoadingDetails[activePage]} />}>
          {pageRegistry[activePage]}
        </Suspense>
      </MobileLayout>

      {activePage !== 'settings' && activePage !== 'order-builder' && !menuOpen && !searchOpen && !selectedProduct && (
        <PricingScenarioNotice settings={settings} onOpenSettings={() => { localStorage.setItem(SETTINGS_TAB_KEY, 'pricing'); handleNavigate('settings'); }} />
      )}

      {menuOpen && (
        <PhoneMenuSheet
          sections={mobileAdminNavAreas.filter((area) => area.id !== 'home')}
          settingsItem={SETTINGS_ITEM}
          activePage={activePage}
          workspaceLabel="Διαχείριση"
          badges={{ deliveries: deliveryBadge }}
          onNavigate={handleNavigate}
          onLogout={() => { localStorage.removeItem('ILIOS_LOCAL_MODE'); signOut(); }}
          onClose={closeMenu}
        />
      )}
      {searchOpen && (
        <Suspense fallback={null}>
          <CommandSearch
            areas={mobileAdminNavAreas}
            extraPages={[SETTINGS_ITEM]}
            recentPages={recentPages}
            activePage={activePage}
            products={products}
            actions={[
              { id: 'new-order', label: 'Νέα παραγγελία', icon: FilePlus2, keywords: 'δημιουργια', run: handleCreateOrder },
              { id: 'new-customer', label: 'Νέος πελάτης', icon: UserPlus, keywords: 'δημιουργια', run: () => { handleNavigate('customers'); requestOpen({ kind: 'new-customer' }); } },
            ]}
            onNavigate={handleNavigate}
            onOpenOrder={(id: string) => { handleNavigate('orders'); requestOpen({ kind: 'order', id }); }}
            onOpenCustomer={(id: string) => { handleNavigate('customers'); requestOpen({ kind: 'customer', id }); }}
            onOpenProduct={(product: Product) => handleProductSelect(product)}
            onClose={closeSearch}
          />
        </Suspense>
      )}

      {selectedProduct && (
        <Suspense fallback={<IliosLoader variant="section" detail="Καρτέλα προϊόντος" />}>
          <MobileProductDetails
            product={selectedProduct}
            initialVariantSuffix={selectedVariantSuffix}
            onClose={() => {
              setSelectedProduct(null);
              setSelectedVariantSuffix(undefined);
            }}
            warehouses={warehouses}
            setPrintItems={setPrintItems}
          />
        </Suspense>
      )}
    </>
  );
}
