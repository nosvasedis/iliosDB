import { formatDecimal } from '../../utils/numberFormat';
import React from 'react';
import { Gem, Activity, Puzzle, Palette, Scroll, Box } from 'lucide-react';

export const getMaterialIcon = (type?: string) => {
    switch (type) {
        case 'Stone': return <Gem size={16} />;
        case 'Cord': return <Activity size={16} />;
        case 'Component': return <Puzzle size={16} />;
        case 'Enamel': return <Palette size={16} />;
        case 'Leather': return <Scroll size={16} />;
        default: return <Box size={16} />;
    }
};

interface SummaryRowProps {
    label: string;
    value: number;
    sub?: string;
    color: string;
}

export const SummaryRow: React.FC<SummaryRowProps> = ({ label, value, sub, color }) => (
    <div className="flex items-center justify-between border-b border-slate-100 py-2.5">
        <div className="flex items-center gap-2">
            <div className={`w-2 h-2 rounded-full ${color}`}></div>
            <span className="text-sm text-slate-700">{label}</span>
        </div>
        <div className="text-right">
            <div className="text-sm font-semibold tabular-nums text-slate-900">{formatDecimal(value, 2)}€</div>
            {sub && <div className="text-xs tabular-nums text-slate-500">{sub}</div>}
        </div>
    </div>
);
