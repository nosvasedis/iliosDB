import ProductPhoto from '../products/ProductPhoto';
import { ComponentFamilyBadge, ComponentFamilyFilter } from '../catalog/ProductClassificationFilters';
import { componentFamilyLabel, getComponentFamily } from '../../features/resources/componentFamilies';
import { formatDecimal } from '../../utils/numberFormat';
import React, { useState, useMemo } from 'react';
import { Product, Material, MaterialType } from '../../types';
import { createPortal } from 'react-dom';
import { Search, Plus, Gem, Puzzle } from 'lucide-react';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import { DIALOG, DialogHeader, OVERLAY, SearchField } from '../ui/kit';
import EmptyState from '../ui/EmptyState';
import { MAT_TYPE_LABELS } from './constants';
import { StoneFamilyBadge } from '../resources/StoneFamily';

interface RecipeItemSelectorModalProps {
    type: 'raw' | 'component';
    productCategory: string;
    allMaterials: Material[];
    allProducts: Product[];
    onClose: () => void;
    onSelect: (item: { type: 'raw', id: string } | { type: 'component', sku: string }) => void;
}

export const RecipeItemSelectorModal: React.FC<RecipeItemSelectorModalProps> = React.memo(({
    type, productCategory, allMaterials, allProducts, onClose, onSelect
}) => {
    const [searchTerm, setSearchTerm] = useState('');
    const [componentFamily, setComponentFamily] = useState('all');
    useEscapeToClose(onClose);

    const suggestionKeywords: Record<string, { types: MaterialType[], names: string[] }> = {
        'Δαχτυλίδι': { types: [MaterialType.Stone], names: ['ζιργκόν'] },
        'Σκουλαρίκια': { types: [MaterialType.Stone], names: ['ζιργκόν', 'πεταλούδα', 'καρφωτάκι'] },
        'Βραχιόλι': { types: [MaterialType.Cord, MaterialType.Leather], names: ['κούμπωμα', 'δέρμα'] },
        'Μενταγιόν': { types: [MaterialType.Leather], names: ['κρίκος', 'κρικάκι', 'κορδόνι'] },
        'Σταυρός': { types: [], names: ['κρίκος', 'κρικάκι'] }
    };

    const { suggestions, others } = useMemo(() => {
        const keywords = Object.entries(suggestionKeywords).find(([catKey]) => productCategory.includes(catKey))?.[1] || { types: [], names: [] };

        let allItems: any[] = [];
        if (type === 'raw') {
            allItems = [...allMaterials];
        } else {
            allItems = allProducts.filter(p => p.is_component);
        }

        const suggestedItems: any[] = [];
        const otherItems: any[] = [];

        allItems.forEach(item => {
            const name = type === 'raw' ? item.name.toLowerCase() : item.sku.toLowerCase();

            const isSuggested = keywords.types.includes(item.type) || keywords.names.some(kw => name.includes(kw));
            if (isSuggested) {
                suggestedItems.push(item);
            } else {
                otherItems.push(item);
            }
        });

        const filterFn = (item: any) => {
            if (type === 'component' && componentFamily !== 'all' && getComponentFamily(item) !== componentFamily) return false;
            const name = type === 'raw' ? item.name.toLowerCase() : item.sku.toLowerCase();
            const description = (item.description || '').toLowerCase();
            const category = type === 'component' ? `${item.category || ''} ${componentFamilyLabel(getComponentFamily(item))}`.toLowerCase() : '';
            const search = searchTerm.toLowerCase();

            return name.includes(search) || description.includes(search) || category.includes(search);
        };

        return {
            suggestions: suggestedItems.filter(filterFn).sort((a, b) => a.name?.localeCompare(b.name) || a.sku?.localeCompare(b.sku)),
            others: otherItems.filter(filterFn).sort((a, b) => a.name?.localeCompare(b.name) || a.sku?.localeCompare(b.sku))
        };
    }, [type, productCategory, allMaterials, allProducts, searchTerm, componentFamily]);

    const handleSelect = (item: any) => {
        if (type === 'raw') {
            onSelect({ type: 'raw', id: item.id });
        } else {
            onSelect({ type: 'component', sku: item.sku });
        }
    };

    const renderListItem = (item: any) => {
        const isComponent = type === 'component';
        const name = isComponent ? item.sku : item.name;
        const description = item.description;
        const imageUrl = isComponent ? item.image_url : null;
        const cost = isComponent
            ? `${formatDecimal((item.active_price || 0), 2)}€`
            : `${formatDecimal((item.cost_per_unit || 0), 2)}€ / ${item.unit}`;

        const ItemIcon = isComponent ? Puzzle : Gem;

        return (
            <button
                key={item.id || item.sku}
                type="button"
                onClick={() => handleSelect(item)}
                className="group flex w-full items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-laurel-500"
            >
                <span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-lg bg-slate-100 text-slate-500">
                    {imageUrl ? <ProductPhoto sku={item.sku} tabIndex={-1} src={imageUrl} alt="" loading="lazy" className="h-full w-full object-cover" /> : <ItemIcon size={18} aria-hidden />}
                </span>
                <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold wrap-break-word text-slate-900">{name}</span>
                    <span className="block truncate text-xs text-slate-600">{description || (isComponent ? 'Χωρίς περιγραφή' : (MAT_TYPE_LABELS[item.type] || item.type))}</span>
                    <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                        {isComponent ? <ComponentFamilyBadge product={item} /> : <StoneFamilyBadge material={item} />}
                        {isComponent && item.category && <span>{item.category}</span>}
                        {!isComponent && item.stones_per_strand && <span className="whitespace-nowrap">{item.stones_per_strand} πέτρες/σειρά</span>}
                    </span>
                </span>
                <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-800">{cost}</span>
                <Plus size={18} className="shrink-0 text-slate-400 group-hover:text-slate-900" aria-hidden />
            </button>
        );
    };

    return createPortal(
        <div className={`fixed inset-0 z-150 flex items-center justify-center p-4 ${OVERLAY}`}>
            <div role="dialog" aria-modal="true" aria-labelledby="recipe-item-title" className={`${DIALOG} h-[75vh] w-full max-w-xl`}>
                <DialogHeader icon={type === 'raw' ? Gem : Puzzle} title={`Επιλογή ${type === 'raw' ? 'Υλικού' : 'Εξαρτήματος'}`} titleId="recipe-item-title" onClose={onClose} />
                <div className="shrink-0 border-b border-slate-200 px-5 py-3">
                    <SearchField
                        label={type === 'component' ? 'Αναζήτηση SKU ή Περιγραφής' : 'Αναζήτηση υλικού'}
                        placeholder={type === 'component' ? 'Αναζήτηση SKU ή Περιγραφής...' : 'Αναζήτηση...'}
                        value={searchTerm}
                        onChange={setSearchTerm}
                        autoFocus
                    />
                    {type === 'component' && <div className="mt-3"><ComponentFamilyFilter value={componentFamily} onChange={setComponentFamily} /></div>}
                </div>
                <div className="custom-scrollbar flex-1 overflow-y-auto overscroll-contain py-2">
                    {suggestions.length > 0 && (
                        <div className="mb-3 border-b border-slate-200 pb-2">
                            <h4 className="px-5 py-2 text-sm font-semibold text-slate-900">Προτεινόμενα</h4>
                            <div className="divide-y divide-slate-100">{suggestions.map(renderListItem)}</div>
                        </div>
                    )}
                    {others.length > 0 && (suggestions.length > 0 || searchTerm) && (
                        <h4 className="px-5 py-2 text-sm font-semibold text-slate-900">Όλα</h4>
                    )}
                    <div className="divide-y divide-slate-100">{others.map(renderListItem)}</div>
                    {suggestions.length === 0 && others.length === 0 && (
                        <EmptyState icon={Search} title="Δεν βρέθηκαν αποτελέσματα." variant="plain" size="compact" />
                    )}
                </div>
            </div>
        </div>,
        document.body,
    );
});
