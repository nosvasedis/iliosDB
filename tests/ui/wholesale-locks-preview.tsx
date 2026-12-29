// Synthetic browser fixture: no request leaves the page, so nothing reaches the live database.
// ?view=pricing (default) | card | imported | registry
import React from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '../../index.css';
import { Gender, PlatingType, ProductionType, type GlobalSettings, type Product } from '../../types';
import { AuthContext } from '../../components/AuthContext';
import { UIProvider } from '../../components/UIProvider';
import PricingManager from '../../components/PricingManager';
import ProductDetails from '../../components/ProductDetails';
import ProductRegistry from '../../components/ProductRegistry';

const settings = { silver_price_gram: 1.9, last_calc_silver_price: 1.8, loss_percentage: 0, barcode_width_mm: 50, barcode_height_mm: 30 } as GlobalSettings;
const product = (sku: string, suffixes: string[], over: Partial<Product> = {}): Product => ({
  sku, prefix: sku.slice(0, 2), category: 'Δαχτυλίδι', gender: Gender.Women, image_url: null, weight_g: 4, plating_type: PlatingType.None, production_type: ProductionType.InHouse,
  active_price: 9.4, draft_price: 9.4, selling_price: 21, stock_qty: 0, sample_qty: 0, molds: [], is_component: false, recipe: [],
  variants: suffixes.map((suffix, i) => ({ suffix, description: ['Κόκκινο ζιργκόν', 'Μαύρος όνυχας', 'Τυρκουάζ'][i % 3], stock_qty: 0, active_price: 9.4 + i, selling_price: 21 + i })),
  labor: { casting_cost: 1, setter_cost: 0, technician_cost: 2, stone_setting_cost: 1, plating_cost_x: 0, plating_cost_d: 0, subcontract_cost: 0 },
  ...over,
} as Product);

const products = [
  product('DA100', ['XKR', 'XMA', 'PKR', 'DTU'], { wholesale_locked_suffixes: ['XKR', 'DTU'] }),
  product('DA101', ['XKR', 'PKR'], { wholesale_locked: true }),
  product('DA102', [], { selling_price_manual_override: true }),
  product('DA103', [], { wholesale_locked: true }),
  ...Array.from({ length: 20 }, (_, i) => product(`DA${110 + i}`, i % 2 ? ['X'] : ['P', 'H'])),
];
products[4].variants![0].selling_price_manual_override = true;
const imported = product('DA900', [], { production_type: ProductionType.Imported });

// Only the catalogue preview is answered, from the products above. Everything else is refused.
window.fetch = async (input) => {
  const url = input instanceof Request ? input.url : String(input);
  if (!url.endsWith('/rpc/pricing_catalog_snapshot_v1')) throw new Error('Fixture: δεν επιτρέπονται αιτήματα.');
  return Response.json({
    fingerprint: 'fixture', settings, recipes: [], materials: [],
    products: products.map(({ variants, recipe, labor, ...row }) => ({ ...row, ...labor })),
    variants: products.flatMap(p => p.variants!.map(v => ({ ...v, product_sku: p.sku }))),
  });
};

const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
([['products', products], ['materials', []], ['molds', []], ['collections', []], ['settings', settings], ['suppliers', []]] as const)
  .forEach(([key, data]) => client.setQueryData([key], data));

const view = new URLSearchParams(window.location.search).get('view') ?? 'pricing';
const card = view === 'imported' ? imported : products[0];
const auth = { profile: { id: 'fixture', role: 'admin', full_name: 'Δοκιμή' } } as unknown as React.ContextType<typeof AuthContext>;

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={client}>
    <AuthContext.Provider value={auth}>
      <UIProvider>
        <main><div className="h-dvh overflow-y-auto p-6">
          {view === 'pricing' && <PricingManager products={products} settings={settings} materials={[]} />}
          {view === 'registry' && <ProductRegistry setPrintItems={() => {}} />}
          {(view === 'card' || view === 'imported') && (
            <ProductDetails product={card} allProducts={products} allMaterials={[]} settings={settings} collections={[]} allMolds={[]} onClose={() => {}} setPrintItems={() => {}} />
          )}
        </div></main>
      </UIProvider>
    </AuthContext.Provider>
  </QueryClientProvider>,
);
