// Synthetic browser fixture: seeded queries, no live database calls or writes.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '../../index.css';
import { Gender, PlatingType, ProductionType, type Product, type UserProfile, type Warehouse } from '../../types';
import type { InventoryAvailability, InventoryEvent } from '../../features/inventory';
import { AuthContext } from '../../components/AuthContext';
import { ProductPhotoViewer } from '../../components/products/ProductPhoto';
import { UIProvider } from '../../components/UIProvider';
import InventoryWorkspace from '../../components/inventory/InventoryWorkspace';
import { inventoryKeys } from '../../hooks/api/useInventory';
import { warehouseKeys } from '../../hooks/api/useWarehouses';
import { SYSTEM_IDS } from '../../lib/supabase';

const params = new URLSearchParams(window.location.search);
const compact = window.innerWidth < 768;
const photo = (hue: number, ring: boolean) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="#fff"/>${ring ? `<circle cx="60" cy="68" r="32" fill="none" stroke="#a9adae" stroke-width="9"/><circle cx="60" cy="34" r="12" fill="hsl(${hue} 55% 42%)"/>` : `<path d="M10 80 Q60 20 110 80" fill="none" stroke="#777" stroke-width="12" stroke-dasharray="13 5"/><circle cx="60" cy="50" r="8" fill="hsl(${hue} 55% 42%)"/>`}</svg>`)}`;
const product = (sku: string, category: string, gender: Gender, suffixes: string[], index: number): Product => ({
  sku, prefix: sku.slice(0, 2), category, gender, image_url: index % 5 === 4 ? null : photo(index * 47, category === 'Δαχτυλίδι'), weight_g: 4, plating_type: PlatingType.None, production_type: ProductionType.InHouse,
  active_price: 10, draft_price: 10, selling_price: 20, stock_qty: 0, sample_qty: 0, molds: [], is_component: false, recipe: [],
  variants: suffixes.map((suffix) => ({ suffix, description: '', stock_qty: 0 })),
  labor: { casting_cost: 0, setter_cost: 0, technician_cost: 0, stone_setting_cost: 0, plating_cost_x: 0, plating_cost_d: 0, subcontract_cost: 0 },
} as Product);
const products = Array.from({ length: 40 }, (_, i) => (i % 2 === 0
  ? product(`DA${String(i + 1).padStart(3, '0')}`, 'Δαχτυλίδι', Gender.Women, ['XKR', 'PCO', 'H'], i)
  : product(`BR${String(i + 1).padStart(3, '0')}`, 'Βραχιόλι', Gender.Men, ['PFI', 'DPAX'], i)));
const warehouses = [
  { id: SYSTEM_IDS.CENTRAL, name: 'Κεντρική Αποθήκη', type: 'Central', is_system: true },
  { id: SYSTEM_IDS.SHOWROOM, name: 'Δειγματολόγιο', type: 'Showroom', is_system: true },
  { id: 'returns', name: 'Έλεγχος Επιστροφών', type: 'Other', is_system: false },
  { id: SYSTEM_IDS.CONSIGNMENTS, name: 'Παρακαταθήκες Πελατών', type: 'Other', is_system: true },
] as Warehouse[];
const row = (index: number, variant: number, warehouse: number, over: Partial<InventoryAvailability>): InventoryAvailability => {
  const onHand = over.onHand ?? 0;
  const reserved = over.reserved ?? 0;
  return {
    productSku: products[index].sku, variantSuffix: products[index].variants![variant].suffix, sizeInfo: '',
    warehouseId: warehouses[warehouse].id, warehouseName: warehouses[warehouse].name, warehouseType: warehouses[warehouse].type,
    incoming: 0, outstandingDemand: 0, productionDemand: 0, purchaseDemand: 0, projectedAvailable: 0, reorderPoint: 0, preferredSupplierId: null, updatedAt: '',
    ...over, onHand, reserved, available: onHand - reserved,
  };
};
const rows = params.has('empty') ? [] : [
  row(0, 0, 0, { onHand: 2, sizeInfo: '52', reserved: 1 }), row(0, 0, 0, { onHand: 1, sizeInfo: '54' }), row(0, 0, 0, { sizeInfo: '56', outstandingDemand: 2 }),
  row(1, 0, 0, { onHand: 1 }), row(4, 1, 0, { onHand: 12 }), row(1, 0, 2, { onHand: 1 }), row(3, 1, 2, { onHand: 1 }),
  row(6, 1, 0, { outstandingDemand: 4 }),
  ...[2, 3, 5, 7, 8, 9, 11].map((index) => row(index, 1, 3, { onHand: 1 })),
  ...(params.has('many') ? products.slice(10).map((_, i) => row(i + 10, 0, 0, { onHand: (i % 6) + 1 })) : []),
];
const event = (id: number, index: number, operationType: string, warehouse: number, onHandDelta: number, transferGroupId: string | null = null): InventoryEvent => ({
  id: String(id), sequenceNo: id, operationType, productSku: products[index].sku, variantSuffix: products[index].variants![0].suffix, sizeInfo: '', warehouseId: warehouses[warehouse].id,
  onHandDelta, reservedDelta: 0, onHandAfter: 1, reservedAfter: 0, referenceType: null, referenceId: null, referenceLineId: null, transferGroupId, reversalOf: null,
  actorUserId: null, actorName: 'Δοκιμή', reason: 'Δοκιμή', createdAt: `2026-12-${String(20 - id).padStart(2, '0')}T10:00:00Z`,
});
const events = params.has('empty') ? [] : [
  event(1, 4, 'manual_stock_increase', 0, 12), ...(params.has('many') ? [0, 1, 2, 3, 5, 6].map((index) => ({ ...event(20 + index, index, 'manual_stock_increase', 0, index + 1), createdAt: event(1, 4, 'x', 0, 1).createdAt })) : []), event(2, 1, 'consignment_return_in', 2, 1, 'a'), event(3, 1, 'consignment_return_out', 3, -1, 'a'),
  event(4, 3, 'transfer_in', 1, 2, 'b'), event(5, 3, 'transfer_out', 0, -2, 'b'), event(6, 0, 'adjustment', 0, -1), event(7, 5, 'consignment_direct_in', 3, 1),
];

const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false, refetchOnReconnect: false } } });
client.setQueryData(inventoryKeys.availability(), rows);
client.setQueryData(warehouseKeys.all, warehouses);
client.setQueryData(inventoryKeys.eventsPage(60), events);
client.setQueryData(inventoryKeys.eventsPage(250), events);
client.setQueryData(inventoryKeys.countSessions(), params.has('session') ? [{}] : []);
client.setQueryData(inventoryKeys.reconciliation(), { blockingCount: params.has('session') ? 2 : 0 });
products.forEach((item) => item.variants!.forEach(({ suffix }) => client.setQueryData([...inventoryKeys.events(), 'item', item.sku, suffix, 15], events.filter((entry) => entry.productSku === item.sku))));

const profile = { id: 'fixture', role: 'admin', full_name: 'Δοκιμή', is_approved: true } as UserProfile;
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={client}>
    <AuthContext.Provider value={{ session: null, user: null, profile, loading: false, signOut: async () => {}, refreshProfile: async () => {} }}>
      <UIProvider>
        <main className={compact ? 'pb-28' : 'p-6 pl-28'}>
          <InventoryWorkspace products={products} compact={compact} onProductSelect={() => {}} onOpenConsignments={() => {}} />
        </main>
        <ProductPhotoViewer />
      </UIProvider>
    </AuthContext.Provider>
  </QueryClientProvider>,
);
