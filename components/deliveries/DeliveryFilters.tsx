import React from 'react';
import { DeliveryFilterKey } from '../../utils/deliveryFilters';
import { SearchField, SegmentedControl } from '../ui/kit';

export type { DeliveryFilterKey };

interface Props {
  filter: DeliveryFilterKey;
  search: string;
  onFilterChange: (filter: DeliveryFilterKey) => void;
  onSearchChange: (search: string) => void;
  /** Το ένα κάτω από το άλλο, για στενή οθόνη. */
  compact?: boolean;
}

const FILTERS: Array<{ value: DeliveryFilterKey; label: string }> = [
  { value: 'all', label: 'Όλα' },
  { value: 'today', label: 'Σήμερα' },
  { value: 'overdue', label: 'Εκπρόθεσμα' },
  { value: 'attention', label: 'Προσοχή' },
  { value: 'completed', label: 'Ολοκληρωμένα' },
];

export default function DeliveryFilters({ filter, search, onFilterChange, onSearchChange, compact = false }: Props) {
  return (
    <div className={compact ? 'space-y-2' : 'flex flex-col gap-2 md:flex-row md:items-center'}>
      <SearchField
        label="Αναζήτηση παραδόσεων"
        value={search}
        onChange={onSearchChange}
        placeholder="Αναζήτηση πελάτη ή παραγγελίας..."
        className="flex-1 max-md:h-11 max-md:[&>input]:text-base"
      />
      <SegmentedControl label="Φίλτρο παραδόσεων" value={filter} onChange={onFilterChange} options={FILTERS} className="[&>button]:max-md:h-9" />
    </div>
  );
}
