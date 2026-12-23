import { formatNumber } from '../../utils/numberFormat';
import React, { useState, useMemo, useRef, useEffect } from 'react';
import { UserCheck, X, Percent, ChevronDown } from 'lucide-react';
import { useSellers } from '../../hooks/api/useSellers';
import { UserProfile } from '../../types';
import { INPUT } from '../ui/kit';

interface SellerPickerProps {
  selectedSellerId: string | undefined;
  selectedSellerName: string | undefined;
  commissionPercent: number | undefined;
  onSellerChange: (sellerId: string | undefined, sellerName: string | undefined, defaultCommission: number | undefined) => void;
  onCommissionChange: (percent: number | undefined) => void;
  /** Compact layout for mobile */
  compact?: boolean;
}

export const SellerPicker: React.FC<SellerPickerProps> = ({
  selectedSellerId,
  selectedSellerName,
  commissionPercent,
  onSellerChange,
  onCommissionChange,
  compact,
}) => {
  const { data: sellers } = useSellers();
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const dropdownRef = useRef<HTMLDivElement>(null);

  const activeSellers = useMemo(() =>
    (sellers || []).filter(s => s.is_approved),
    [sellers]
  );

  const filteredSellers = useMemo(() => {
    if (!search) return activeSellers;
    const lower = search.toLowerCase();
    return activeSellers.filter(s =>
      s.full_name.toLowerCase().includes(lower) ||
      s.email.toLowerCase().includes(lower)
    );
  }, [activeSellers, search]);

  const selectedSeller = useMemo(() =>
    activeSellers.find(s => s.id === selectedSellerId),
    [activeSellers, selectedSellerId]
  );

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setSearch('');
      }
    };
    if (isOpen) document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [isOpen]);

  const handleSelect = (seller: UserProfile) => {
    onSellerChange(seller.id, seller.full_name, seller.commission_percent ?? undefined);
    onCommissionChange(seller.commission_percent ?? undefined);
    setIsOpen(false);
    setSearch('');
  };

  const handleClear = () => {
    onSellerChange(undefined, undefined, undefined);
    onCommissionChange(undefined);
  };

  const closeList = () => {
    setIsOpen(false);
    setSearch('');
  };

  return (
    <div className={compact ? 'space-y-2' : 'grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2'}>
      <div className="min-w-0">
        <span className="mb-1.5 block text-xs font-semibold text-slate-600">Πλασιέ{compact ? ' (προαιρετικά)' : ''}</span>
        <div
          className="relative"
          ref={dropdownRef}
          onKeyDown={e => {
            if (e.key !== 'Escape' || !isOpen) return;
            e.preventDefault();
            closeList();
          }}
        >
          <button
            type="button"
            onClick={() => setIsOpen(!isOpen)}
            aria-expanded={isOpen}
            title={selectedSeller?.email}
            className={`flex w-full items-center gap-2 rounded-xl border pl-3 text-left transition-colors ${compact ? 'h-12 text-base' : 'h-10 text-sm'} ${selectedSellerId ? 'border-laurel-300 bg-laurel-50 pr-17' : 'border-slate-200 bg-white pr-9 hover:border-slate-300'}`}
          >
            <UserCheck size={16} className={`shrink-0 ${selectedSellerId ? 'text-laurel-600' : 'text-slate-400'}`} aria-hidden />
            <span className={`truncate ${selectedSellerId ? 'font-semibold text-slate-900' : 'text-slate-500'}`}>
              {selectedSellerName || (compact ? 'Επιλέξτε πλασιέ...' : 'Χωρίς πλασιέ')}
            </span>
          </button>
          <ChevronDown size={16} className={`pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} aria-hidden />
          {selectedSellerId && (
            <button
              type="button"
              onClick={handleClear}
              aria-label="Αφαίρεση πλασιέ"
              title="Αφαίρεση πλασιέ"
              className="absolute right-8 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg text-slate-500 transition-colors hover:bg-red-50 hover:text-red-700"
            >
              <X size={15} aria-hidden />
            </button>
          )}

          {isOpen && (
            <div className="absolute left-0 right-0 top-full z-50 mt-1 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
              {activeSellers.length > 3 && (
                <div className="border-b border-slate-100 p-2">
                  <input
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                    aria-label="Αναζήτηση πλασιέ"
                    placeholder="Αναζήτηση πλασιέ..."
                    className={`max-md:text-base ${INPUT}`}
                    autoFocus
                  />
                </div>
              )}
              <div className="max-h-52 divide-y divide-slate-100 overflow-y-auto">
                {filteredSellers.map(s => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => handleSelect(s)}
                    className={`flex w-full items-center gap-3 px-3 py-2 text-left transition-colors ${s.id === selectedSellerId ? 'bg-laurel-50' : 'hover:bg-slate-50'}`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-slate-900">{s.full_name}</span>
                      <span className="block truncate text-xs text-slate-500">{s.email}</span>
                    </span>
                    {s.commission_percent != null && (
                      <span className="shrink-0 text-sm font-medium tabular-nums text-slate-600">{formatNumber(s.commission_percent)}%</span>
                    )}
                  </button>
                ))}
                {filteredSellers.length === 0 && (
                  <div className="p-4 text-center text-sm text-slate-500">{compact ? 'Δεν βρέθηκαν πλασιέ' : 'Δεν βρέθηκαν ενεργοί πλασιέ'}</div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Commission: only with a seller */}
      {selectedSellerId && (
        <label className={compact ? 'block' : 'block w-28'}>
          <span className="mb-1.5 block text-xs font-semibold text-slate-600">Προμήθεια</span>
          <span className="relative block">
            <input
              value={commissionPercent != null ? commissionPercent : ''}
              onChange={e => {
                const val = e.target.value.replace(/[^0-9.,]/g, '');
                onCommissionChange(val ? Number(val.replace(',', '.')) : undefined);
              }}
              aria-label="Προμήθεια (%)"
              className={`pr-8 tabular-nums ${compact ? 'h-12 max-md:text-base' : 'h-10'} ${INPUT}`}
              placeholder="π.χ. 5"
              inputMode="decimal"
            />
            <Percent size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden />
          </span>
        </label>
      )}
    </div>
  );
};
