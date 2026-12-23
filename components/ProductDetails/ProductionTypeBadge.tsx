import React from 'react';
import { Factory, Globe } from 'lucide-react';
import { ProductionType } from '../../types';

export default function ProductionTypeBadge({ productionType }: { productionType: ProductionType }) {
    const isImported = productionType === ProductionType.Imported;
    const Icon = isImported ? Globe : Factory;

    return (
        <span className={`inline-flex min-h-10 items-center gap-2 text-sm font-medium ${isImported ? 'text-violet-800' : 'text-slate-800'}`}>
            <Icon size={15} aria-hidden="true" />
            {isImported ? 'Εισαγόμενο' : 'Ιδιοπαραγωγή'}
        </span>
    );
}
