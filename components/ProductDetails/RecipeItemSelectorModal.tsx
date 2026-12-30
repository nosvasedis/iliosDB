import ProductPhoto from '../products/ProductPhoto';
import { ComponentFamilyBadge, ComponentFamilyFilter } from '../catalog/ProductClassificationFilters';
import { componentFamilyLabel, getComponentFamily } from '../../features/resources/componentFamilies';
import React, { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, Gem, Package, Plus, Puzzle, Search } from 'lucide-react';
import { Material, MaterialType, Product } from '../../types';
import { formatDecimal } from '../../utils/pricingEngine';
import { getMaterialTypeLabel, getRecipeMaterialSubtitle } from '../../features/products';
import { getStoneFamily, stoneFamilyLabel } from '../../features/resources/stoneFamilies';
import { normalizeGreekForSearch } from '../../utils/greekSearch';
import { Button, DialogFooter, DialogHeader } from '../ui/kit';
import EmptyState from '../ui/EmptyState';
import { StoneFamilyBadge } from '../resources/StoneFamily';

export type RecipeSelection = { type: 'raw', id: string } | { type: 'component', sku: string };
type PickerItem = Material | Product;

const SUGGESTION_KEYWORDS: Record<string, { types: MaterialType[], names: string[] }> = {
    'Δαχτυλίδι': { types: [MaterialType.Stone], names: ['ζιργκόν'] },
    'Σκουλαρίκια': { types: [MaterialType.Stone], names: ['ζιργκόν', 'πεταλούδα', 'καρφωτάκι'] },
    'Βραχιόλι': { types: [MaterialType.Cord, MaterialType.Leather], names: ['κούμπωμα', 'δέρμα'] },
    'Μενταγιόν': { types: [MaterialType.Leather], names: ['κρίκος', 'κρικάκι', 'κορδόνι'] },
    'Σταυρός': { types: [], names: ['κρίκος', 'κρικάκι'] }
};

const RecipeItemSelectorModal = React.memo(({
    type, productCategory, allMaterials, allProducts, currentMaterialId, stoneCode, onClose, onSelect
}: {
    type: 'raw' | 'component',
    productCategory: string,
    allMaterials: Material[],
    allProducts: Product[],
    currentMaterialId?: string,
    stoneCode?: string | null,
    onClose: () => void,
    onSelect: (item: RecipeSelection) => void
}) => {
    const [searchTerm, setSearchTerm] = useState('');
    const [componentFamily, setComponentFamily] = useState('all');
    const dialogRef = useRef<HTMLDialogElement>(null);
    const searchRef = useRef<HTMLInputElement>(null);
    const titleId = useId();
    const isReplacing = currentMaterialId !== undefined;
    const currentMaterial = isReplacing ? allMaterials.find(item => item.id === currentMaterialId) : undefined;
    const title = isReplacing ? 'Αλλαγή υλικού' : type === 'raw' ? 'Επιλογή υλικού' : 'Επιλογή εξαρτήματος';

    useLayoutEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return;
        dialog.showModal();
        searchRef.current?.focus();
        return () => dialog.close();
    }, []);

    const { suggestions, others } = useMemo(() => {
        const keywords = Object.entries(SUGGESTION_KEYWORDS).find(([catKey]) => productCategory.includes(catKey))?.[1] || { types: [], names: [] };
        const allItems: PickerItem[] = type === 'raw' ? allMaterials : allProducts.filter(p => p.is_component);
        const tokens = normalizeGreekForSearch(searchTerm.trim()).split(/\s+/).filter(Boolean);
        const suggestions: PickerItem[] = [];
        const others: PickerItem[] = [];
        const nameOf = (item: PickerItem) => 'sku' in item ? item.sku : item.name;

        for (const item of allItems) {
            const name = nameOf(item);
            const family = 'sku' in item ? getComponentFamily(item) : null;
            if (componentFamily !== 'all' && family !== componentFamily) continue;

            const classification = 'sku' in item
                ? componentFamilyLabel(family)
                : `${getMaterialTypeLabel(item.type)} ${stoneFamilyLabel(getStoneFamily(item))}`;
            const searchText = normalizeGreekForSearch(`${name} ${item.description || ''} ${classification}`);
            if (!tokens.every(token => searchText.includes(token))) continue;

            const isSuggested = ('type' in item && keywords.types.includes(item.type)) || keywords.names.some(keyword => name.toLowerCase().includes(keyword));
            (isSuggested ? suggestions : others).push(item);
        }

        const sortByName = (a: PickerItem, b: PickerItem) => nameOf(a).localeCompare(nameOf(b), 'el');
        return { suggestions: suggestions.sort(sortByName), others: others.sort(sortByName) };
    }, [type, productCategory, allMaterials, allProducts, searchTerm, componentFamily]);

    const renderListItem = (item: PickerItem) => {
        const isComponent = 'sku' in item;
        const name = isComponent ? item.sku : item.name;
        const description = isComponent ? item.description : getRecipeMaterialSubtitle(item);
        const imageUrl = isComponent ? item.image_url : null;
        const isCurrent = !isComponent && item.id === currentMaterialId;
        const materialCost = isComponent ? 0 : (stoneCode ? item.variant_prices?.[stoneCode] : undefined) ?? item.cost_per_unit;
        const cost = isComponent
            ? `${formatDecimal((item.active_price || 0), 2)}€`
            : `${formatDecimal(materialCost, 2)}€ / ${item.unit}`;
        const ItemIcon = isComponent ? Puzzle : getStoneFamily(item) ? Gem : Package;
        const ActionIcon = isCurrent ? Check : isReplacing ? ArrowRight : Plus;

        return (
            <button
                key={isComponent ? item.sku : item.id}
                type="button"
                aria-current={isCurrent || undefined}
                onClick={() => onSelect(isComponent ? { type: 'component', sku: item.sku } : { type: 'raw', id: item.id })}
                className={`group flex w-full items-center gap-3 px-5 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-laurel-500 ${isCurrent ? 'bg-laurel-50' : 'hover:bg-slate-50'}`}
            >
                <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-100 text-slate-500">
                    {imageUrl ? <ProductPhoto sku={'sku' in item ? item.sku : ''} tabIndex={-1} src={imageUrl} alt="" loading="lazy" className="h-full w-full object-cover" /> : <ItemIcon size={18} />}
                </span>
                <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold wrap-break-word text-slate-900">{name}</span>
                    <span className="block text-xs wrap-break-word text-slate-600">{description || 'Χωρίς περιγραφή'}</span>
                    <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        {!isComponent && <StoneFamilyBadge material={item} />}
                        {isComponent && <ComponentFamilyBadge product={item} />}
                        {isComponent && item.category && (
                            <span className="text-xs text-slate-500">{item.category}</span>
                        )}
                        {!isComponent && item.stones_per_strand && (
                            <span className="whitespace-nowrap text-xs text-slate-500">
                                {item.stones_per_strand} πέτρες/σειρά
                            </span>
                        )}
                    </span>
                </span>
                <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-800">{cost}</span>
                <span className={`flex shrink-0 items-center gap-1.5 ${isCurrent ? 'text-laurel-700' : 'text-slate-400 group-hover:text-slate-900'}`}>
                    {isCurrent && <span className="text-xs font-semibold">Τρέχον</span>}
                    <ActionIcon size={18} aria-hidden />
                </span>
            </button>
        );
    };

    return (
        <dialog
            ref={dialogRef}
            aria-labelledby={titleId}
            className="fixed inset-0 m-auto h-[82dvh] max-h-176 w-[calc(100%-1.5rem)] max-w-xl overflow-hidden rounded-3xl bg-white p-0 shadow-2xl backdrop:bg-slate-950/45"
            onCancel={event => { event.preventDefault(); onClose(); }}
            onClick={event => { if (event.target === event.currentTarget) onClose(); }}
        >
            <div className="flex h-full min-h-0 flex-col">
                <DialogHeader
                    icon={type === 'raw' ? Gem : Puzzle}
                    title={title}
                    titleId={titleId}
                    description={isReplacing ? <span title={currentMaterial?.name ?? currentMaterialId}>Τρέχον υλικό <span className="font-semibold text-slate-800">{currentMaterial?.name ?? currentMaterialId}</span></span> : undefined}
                    onClose={onClose}
                />
                <div className="shrink-0 border-b border-slate-200 px-5 py-3">
                    <div className="relative">
                        <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                        <input
                            ref={searchRef}
                            type="text"
                            aria-label={type === 'raw' ? 'Αναζήτηση υλικών' : 'Αναζήτηση εξαρτημάτων'}
                            placeholder={type === 'raw' ? 'Όνομα, περιγραφή ή ομάδα υλικού…' : 'SKU, περιγραφή ή ομάδα…'}
                            value={searchTerm}
                            onChange={e => setSearchTerm(e.target.value)}
                            className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-10 pr-3 text-base text-slate-900 outline-hidden focus:border-laurel-500 focus:ring-3 focus:ring-laurel-500/15 sm:text-sm"
                        />
                    </div>
                    {type === 'component' && <div className="mt-3"><ComponentFamilyFilter value={componentFamily} onChange={setComponentFamily} /></div>}
                </div>
                <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain py-2">
                    {suggestions.length > 0 && (
                        <div>
                            <h4 className="px-5 py-2 text-sm font-semibold text-slate-900">Προτεινόμενα</h4>
                            <div className="divide-y divide-slate-100">{suggestions.map(renderListItem)}</div>
                        </div>
                    )}
                    {others.length > 0 && (
                        <div className={suggestions.length > 0 ? 'mt-3 border-t border-slate-200 pt-2' : undefined}>
                            <h4 className="px-5 py-2 text-sm font-semibold text-slate-900">{type === 'raw' ? 'Υλικά' : 'Εξαρτήματα'}</h4>
                            <div className="divide-y divide-slate-100">{others.map(renderListItem)}</div>
                        </div>
                    )}
                    {suggestions.length === 0 && others.length === 0 && (
                        <div role="status"><EmptyState icon={Search} title="Δεν βρέθηκαν αποτελέσματα." variant="plain" size="compact" /></div>
                    )}
                </div>
                <DialogFooter><Button onClick={onClose}>Ακύρωση</Button></DialogFooter>
            </div>
        </dialog>
    );
});

export default RecipeItemSelectorModal;
