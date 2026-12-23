import React from 'react';
import { COMPONENT_FAMILIES, getComponentFamily, componentFamilyLabel } from '../../features/resources/componentFamilies';
import { PRODUCT_THEMES, type ProductTheme } from '../../features/products/productThemes';

const selectClass = 'w-full min-w-0 h-10 rounded-xl border border-slate-200 bg-white px-3 text-base text-slate-900 sm:text-sm outline-hidden transition-colors hover:border-slate-300 focus:border-laurel-500 focus:ring-3 focus:ring-laurel-500/15';
export function ThemeFilter({ value = 'all', onChange }: { value?: string; onChange: (value: ProductTheme | 'all') => void }) {
  return <label className="block min-w-0 space-y-1.5 text-xs font-semibold text-slate-600"><span>Θέμα</span><select className={selectClass} value={value} onChange={event => onChange(event.target.value as ProductTheme | 'all')}>
    <option value="all">Όλα τα θέματα</option>{PRODUCT_THEMES.map(theme => <option key={theme.id} value={theme.id}>{theme.label}</option>)}
  </select></label>;
}
export function ComponentFamilyFilter({ value = 'all', onChange }: { value?: string; onChange: (value: string) => void }) {
  return <label className="block min-w-0 space-y-1.5 text-xs font-semibold text-slate-600"><span>Ομάδα εξαρτήματος STX</span><select className={selectClass} value={value} onChange={event => onChange(event.target.value)}>
    <option value="all">Όλες οι ομάδες STX</option>{COMPONENT_FAMILIES.map(family => <option key={family.id} value={family.id}>{family.label}</option>)}
  </select></label>;
}
export function ComponentFamilyBadge({ product }: { product: { is_component?: boolean; description?: string | null } }) {
  const family = getComponentFamily(product);
  return family ? <span className="inline-flex shrink-0 whitespace-nowrap rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-700">{componentFamilyLabel(family)}</span> : null;
}
