import React from 'react';
import type { OrderPriceMode } from '../../utils/orderPricing';

export default function OrderPriceModeToggle({ value, onChange }: {
    value: OrderPriceMode;
    onChange: (mode: OrderPriceMode) => void;
}) {
    return (
        <label className="inline-flex cursor-pointer items-center gap-2 whitespace-nowrap py-1 text-xs font-medium text-slate-600 hover:text-slate-900">
            <input
                type="checkbox"
                role="switch"
                aria-label="Λιανική ×3"
                checked={value === 'retail'}
                onChange={event => onChange(event.target.checked ? 'retail' : 'wholesale')}
                className="h-4 w-4 accent-ink"
            />
            Λιανική ×3
        </label>
    );
}
