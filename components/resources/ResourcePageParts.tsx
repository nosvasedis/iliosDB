import React from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Gem, LayoutGrid, List as ListIcon, MapPin, type LucideIcon } from 'lucide-react';
import { SegmentedControl } from '../ui/kit';

/** What Υλικά and Λάστιχα share, so the two halves of the page stay the same page. */

export type ResourceTab = 'materials' | 'molds';

export function ResourceSwitch({ value, onChange }: { value: ResourceTab; onChange?: (tab: ResourceTab) => void }) {
  return (
    <SegmentedControl<ResourceTab>
      label="Υλικά ή λάστιχα"
      value={value}
      onChange={(tab) => onChange?.(tab)}
      options={[
        { value: 'materials', label: 'Υλικά', icon: Gem },
        { value: 'molds', label: 'Λάστιχα', icon: MapPin },
      ]}
    />
  );
}

export function ViewSwitch({ value, onChange }: { value: 'grid' | 'table'; onChange: (view: 'grid' | 'table') => void }) {
  return (
    <SegmentedControl<'grid' | 'table'>
      label="Προβολή"
      value={value}
      onChange={onChange}
      options={[
        { value: 'table', label: 'Πίνακας', icon: ListIcon, iconOnly: true },
        { value: 'grid', label: 'Κάρτες', icon: LayoutGrid, iconOnly: true },
      ]}
    />
  );
}

export const TOOLBAR_SELECT =
  'h-10 min-w-0 max-w-44 truncate rounded-xl border border-slate-200 bg-white px-2.5 text-sm font-medium text-slate-700 outline-hidden transition-colors hover:border-slate-300 focus:border-laurel-500 focus:ring-3 focus:ring-laurel-500/15';

export const SearchKey = () => (
  <kbd className="mr-1 hidden rounded-md border border-slate-200 bg-slate-50 px-1.5 font-sans text-[11px] font-medium text-slate-500 sm:block" aria-hidden="true">/</kbd>
);

/** Column title that sorts the table. */
export function SortHeader({ active, direction, onSort, children, align = 'left', className = '' }: {
  active: boolean;
  direction: 1 | -1;
  onSort: () => void;
  children: React.ReactNode;
  align?: 'left' | 'right';
  className?: string;
}) {
  const Icon = !active ? ArrowUpDown : direction === 1 ? ArrowUp : ArrowDown;
  return (
    <th scope="col" aria-sort={active ? (direction === 1 ? 'ascending' : 'descending') : 'none'} className={`px-3 py-2.5 font-semibold ${align === 'right' ? 'text-right' : 'text-left'} ${className}`}>
      <button type="button" onClick={onSort} className={`inline-flex items-center gap-1 whitespace-nowrap transition-colors ${align === 'right' ? 'flex-row-reverse' : ''} ${active ? 'text-slate-900' : 'hover:text-slate-900'}`}>
        {children} <Icon size={12} className={active ? 'text-laurel-600' : 'text-slate-400'} aria-hidden="true" />
      </button>
    </th>
  );
}

/** Appears after the title has scrolled away; keeps the page's main action at hand. */
export function FloatingActions({ visible, children }: { visible: boolean; children: React.ReactNode }) {
  return (
    <div inert={!visible} className={`fixed bottom-6 right-6 z-100 flex items-center gap-2 transition-opacity duration-200 ${visible ? 'opacity-100' : 'pointer-events-none opacity-0'}`}>
      {children}
    </div>
  );
}

export function FloatingPrimary({ icon: Icon, onClick, children }: { icon: LucideIcon; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="flex h-12 items-center gap-2 whitespace-nowrap rounded-full bg-laurel-600 px-5 text-sm font-semibold text-white shadow-lg transition-colors hover:bg-laurel-700">
      <Icon size={18} aria-hidden="true" /> {children}
    </button>
  );
}
