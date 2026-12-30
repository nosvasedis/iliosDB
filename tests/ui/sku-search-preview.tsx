// Synthetic browser fixture for the finish/stone search and the photo viewer: seeded queries, no live database calls.
// ?view=stats | analytics | registry | command | orders | mobile-analytics | mobile-registry
import React from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '../../index.css';
import { Gender, OrderStatus, PlatingType, ProductionType, type GlobalSettings, type Order, type Product, type UserProfile } from '../../types';
import { AuthContext } from '../../components/AuthContext';
import { UIProvider } from '../../components/UIProvider';
import { PrintProvider } from '../../components/PrintContext';
import { ProductPhotoViewer } from '../../components/products/ProductPhoto';
import TopVariantsAnalyticsModal from '../../components/dashboard/TopVariantsAnalyticsModal';
import AnalyticsView from '../../components/AnalyticsView';
import ProductRegistry from '../../components/ProductRegistry';
import SkuOrderSearchModal from '../../components/orders/SkuOrderSearchModal';
import CommandSearch from '../../components/navigation/CommandSearch';
import MobileAnalytics from '../../components/mobile/MobileAnalytics';
import MobileRegistry from '../../components/mobile/MobileRegistry';
import { buildFinanceLineEvents } from '../../utils/financeAnalytics';
import { orderKeys } from '../../features/orders/keys';
import { legalKeys } from '../../features/legal/keys';

const view = new URLSearchParams(location.search).get('view') || 'stats';
const photo = (hue: number) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="0 0 120 120"><rect width="120" height="120" fill="#fff"/><circle cx="60" cy="68" r="32" fill="none" stroke="#a9adae" stroke-width="9"/><circle cx="60" cy="34" r="12" fill="hsl(${hue} 55% 42%)"/></svg>`)}`;
const SUFFIXES = [['X', 'XLR', 'P', 'PLR'], ['LR', 'DLR', 'XLE'], ['XKR', 'PCO', ''], ['XLR', 'H', 'D'], ['P', 'PTG']];
const products = Array.from({ length: 40 }, (_, i) => {
  const [prefix, category] = [['RN', 'Δαχτυλίδι'], ['XR', 'Βραχιόλι'], ['SK', 'Σκουλαρίκια'], ['MN', 'Μενταγιόν']][i % 4];
  return {
    sku: `${prefix}${String(i + 1).padStart(3, '0')}`, prefix, category, gender: Gender.Women, image_url: i % 9 === 8 ? null : photo(i * 47), weight_g: 4, plating_type: PlatingType.None,
    production_type: ProductionType.InHouse, active_price: 10, draft_price: 10, selling_price: 20 + i, stock_qty: 0, sample_qty: 0, molds: [], is_component: false, recipe: [],
    variants: SUFFIXES[i % 5].map((suffix) => ({ suffix, description: '', stock_qty: 0, selling_price: 22 + i })),
    labor: { casting_cost: 1, setter_cost: 0, technician_cost: 2, stone_setting_cost: 0, plating_cost_x: 1, plating_cost_d: 1, subcontract_cost: 0 },
  };
}) as unknown as Product[];
const customers = ['Κοσμήματα Αιγαίο', 'Ασημένια Στιγμή', 'Χρυσό Μίτο'].map((full_name, i) => ({ id: `c${i}`, full_name }));
const orders = Array.from({ length: 24 }, (_, i) => ({
  id: `ORD-${100 + i}`, customer_id: `c${i % 3}`, customer_name: customers[i % 3].full_name, created_at: new Date(Date.now() - i * 6 * 86400000).toISOString(), vat_rate: 0.24, discount_percent: 0, total_price: 200,
  status: i % 6 === 5 ? OrderStatus.Pending : OrderStatus.Delivered,
  items: [0, 1, 2].map((n) => { const p = products[(i * 3 + n) % 40]; return { sku: p.sku, variant_suffix: p.variants![(i + n) % p.variants!.length].suffix, quantity: 1 + ((i + n) % 5), price_at_order: 25, product_details: p }; }),
})) as unknown as Order[];
const settings = { silver_price_gram: 1, loss_percentage: 0, barcode_width_mm: 50, barcode_height_mm: 30, retail_barcode_width_mm: 50, retail_barcode_height_mm: 30, last_calc_silver_price: 1 } as GlobalSettings;
const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false, refetchOnReconnect: false, refetchOnMount: false } } });
([[['products'], products], [['materials'], []], [['settings'], settings], [['collections'], []], [['molds'], []], [['sellers'], []], [['suppliers'], []], [orderKeys.all, orders], [orderKeys.list(), orders],
  [orderKeys.customers(), customers], [orderKeys.shipments(), []], [orderKeys.shipmentItems(), []], [legalKeys.documentTotals(), []], [['product_links'], []]] as [readonly unknown[], unknown][]).forEach(([key, data]) => client.setQueryData(key, data));
const events = buildFinanceLineEvents({ orders, shipments: [], shipmentItems: [], products, materials: [], settings, collections: [], sellers: [] });
const none = () => {};
const profile = { id: 'fixture', role: 'admin', full_name: 'Δοκιμή', is_approved: true } as UserProfile;
const SCREENS: Record<string, () => React.ReactNode> = {
  stats: () => <TopVariantsAnalyticsModal realizedEvents={events.realized} backlogEvents={events.backlog} products={products} orders={orders} periodLabel="Φέτος" periodMode="current_year" onPeriodChange={none} onClose={none} />,
  analytics: () => <AnalyticsView products={products} onBack={none} />,
  registry: () => <ProductRegistry />,
  orders: () => <SkuOrderSearchModal isOpen orders={orders} products={products} onClose={none} />,
  command: () => <CommandSearch areas={[]} recentPages={[]} activePage={'x' as string} actions={[]} products={products} onNavigate={none} onOpenProduct={none} onClose={() => { document.body.dataset.closed = 'yes'; }} />,
  'mobile-analytics': () => <MobileAnalytics products={products} />,
  'mobile-registry': () => <MobileRegistry products={products} onProductSelect={(p) => { document.body.dataset.opened = p.sku; }} />,
};
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={client}>
    <AuthContext.Provider value={{ session: null, user: null, profile, loading: false, signOut: async () => {}, refreshProfile: async () => {} }}>
      <UIProvider><PrintProvider><main className="flex h-dvh flex-col"><div className="min-h-0 flex-1 overflow-y-auto">{SCREENS[view]()}</div></main><ProductPhotoViewer /></PrintProvider></UIProvider>
    </AuthContext.Provider>
  </QueryClientProvider>,
);
