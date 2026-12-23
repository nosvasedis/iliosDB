import { formatNumber } from '../../utils/numberFormat';
import React from 'react';
import { LucideIcon } from 'lucide-react';

export interface DetailsTab {
    id: 'overview' | 'production' | 'variants' | 'linked' | 'barcodes';
    label: string;
    icon: LucideIcon;
    count?: number;
}

export default function DetailsTabBar({
    tabs,
    activeTab,
    onChange,
}: {
    tabs: DetailsTab[];
    activeTab: DetailsTab['id'];
    onChange: (id: DetailsTab['id']) => void;
}) {
    return (
        // overflow-y must be hidden explicitly: overflow-x:auto alone makes the browser
        // add a vertical scroll gutter for the 2px active indicator.
        <nav role="tablist" aria-label="Ενότητες καρτέλας SKU" className="sku-no-scrollbar flex w-full items-stretch gap-6 overflow-x-auto overflow-y-hidden">
            {tabs.map((tab) => {
                const isActive = activeTab === tab.id;
                return (
                    <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        onClick={() => onChange(tab.id)}
                        className={`flex h-12 shrink-0 select-none items-center gap-2 border-b-2 px-0.5 text-sm font-semibold transition-colors ${
                            isActive ? 'border-laurel-500 text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-900'
                        }`}
                    >
                        <tab.icon size={16} className={isActive ? 'text-laurel-600' : 'text-slate-400'} aria-hidden />
                        <span>{tab.label}</span>
                        {typeof tab.count === 'number' && (
                            <span className="text-xs font-medium tabular-nums text-slate-500">
                                {formatNumber(tab.count)}
                            </span>
                        )}
                    </button>
                );
            })}
        </nav>
    );
}
