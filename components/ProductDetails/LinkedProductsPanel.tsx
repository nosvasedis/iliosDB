import ProductPhoto from '../products/ProductPhoto';
import Spinner from '../ui/Spinner';
import React, { useMemo, useState } from 'react';
import { ExternalLink, GalleryHorizontalEnd, ImageIcon, Link2, Plus, Trash2, X, ZoomIn } from 'lucide-react';
import type { Product } from '../../types';
import { expandSkuRange, findProductByScannedCode, formatCurrency } from '../../utils/pricingEngine';
import { formatCount, formatNumber } from '../../utils/numberFormat';
import { searchMastersByPrefix } from '../../features/orders/skuPrefixSearch';
import { getLinkedSets, useProductLinkIndex } from '../../features/products/productLinks';
import { useDeleteProductLinkGroup, useSaveProductLinkGroup } from '../../hooks/api/useProducts';
import { useProductQuickViews } from '../products/useProductQuickViews';
import { productToFanItem } from '../products/productFanItems';
import SkuColorizedText from '../SkuColorizedText';
import { DetailsButton, DetailsSection, detailsInputClass } from './detailsUi';

interface Props {
    sku: string;
    allProducts: Product[];
    onOpenProduct?: (product: Product) => void;
    showToast: (message: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
    confirm: (options: { title: string; message: string; confirmText?: string; cancelText?: string; isDestructive?: boolean }) => Promise<boolean | null>;
}

/** Resolve typed codes («BR344, SK227», ranges «BR340-BR344», variant codes) to master products. */
function resolveTypedCodes(input: string, products: Product[], productsBySku: Map<string, Product>) {
    const found: Product[] = [];
    const unknown: string[] = [];
    input
        .split(/[\s,;]+/)
        .map((token) => token.trim().toUpperCase())
        .filter(Boolean)
        .flatMap((token) => expandSkuRange(token))
        .forEach((code) => {
            const product = productsBySku.get(code) ?? findProductByScannedCode(code, products)?.product;
            if (product && !product.is_component) found.push(product);
            else unknown.push(code);
        });
    return { found, unknown };
}

function SkuPicker({
    products,
    productsBySku,
    exclude,
    disabled,
    placeholder,
    onPick,
    onUnknown,
}: {
    products: Product[];
    productsBySku: Map<string, Product>;
    exclude: ReadonlySet<string>;
    disabled?: boolean;
    placeholder: string;
    onPick: (products: Product[]) => void;
    onUnknown: (codes: string[]) => void;
}) {
    const [term, setTerm] = useState('');
    const matches = useMemo(() => {
        if (/[\s,;]/.test(term.trim())) return [];
        return (searchMastersByPrefix(products, term, 12)?.products || []).filter((product) => !exclude.has(product.sku));
    }, [products, term, exclude]);

    const commit = () => {
        const { found, unknown } = resolveTypedCodes(term, products, productsBySku);
        const fresh = found.filter((product, index) => !exclude.has(product.sku) && found.findIndex((other) => other.sku === product.sku) === index);
        if (fresh.length > 0) onPick(fresh);
        if (unknown.length > 0) onUnknown(unknown);
        if (fresh.length > 0 || unknown.length === 0) setTerm('');
    };

    return (
        <div className="relative">
            <div className="flex gap-2">
                <input
                    value={term}
                    disabled={disabled}
                    onChange={(event) => setTerm(event.target.value.toUpperCase())}
                    onKeyDown={(event) => {
                        if (event.key === 'Enter') { event.preventDefault(); commit(); }
                        if (event.key === 'Escape') setTerm('');
                    }}
                    placeholder={placeholder}
                    aria-label={placeholder}
                    className={`${detailsInputClass} min-w-0 flex-1 uppercase placeholder:normal-case`}
                />
                <DetailsButton size="md" icon={Plus} onClick={commit} disabled={disabled || !term.trim()}>Προσθήκη</DetailsButton>
            </div>
            {matches.length > 0 && term.trim().length >= 2 && (
                <div className="absolute inset-x-0 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-lg">
                    {matches.map((product) => (
                        <button
                            key={product.sku}
                            type="button"
                            onClick={() => { onPick([product]); setTerm(''); }}
                            className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-slate-100"
                        >
                            <span className="h-9 w-9 shrink-0 overflow-hidden rounded-lg bg-slate-100">
                                {product.image_url ? <ProductPhoto sku={product.sku} tabIndex={-1} src={product.image_url} alt="" className="h-full w-full object-cover" /> : <ImageIcon size={14} className="m-auto mt-2.5 text-slate-300" />}
                            </span>
                            <span className="min-w-0 flex-1">
                                <span className="block text-sm"><SkuColorizedText sku={product.sku} suffix="" gender={product.gender} mono /></span>
                                <span className="block truncate text-xs text-slate-500">{product.category}</span>
                            </span>
                            {product.link_groups && product.link_groups.length > 0 && (
                                <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700"><Link2 size={10} /> σε σετ</span>
                            )}
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}

/**
 * «Σετ» tab of the SKU card: the curated sets this master SKU belongs to.
 * Changes save immediately (they also change the other members), not with the card draft.
 */
export default function LinkedProductsPanel({ sku, allProducts, onOpenProduct, showToast, confirm }: Props) {
    const linkIndex = useProductLinkIndex(allProducts);
    const productsBySku = useMemo(() => new Map(allProducts.map((product) => [product.sku, product])), [allProducts]);
    const sellable = useMemo(() => allProducts.filter((product) => !product.is_component), [allProducts]);
    const sets = useMemo(() => getLinkedSets(sku, linkIndex), [sku, linkIndex]);
    const saveGroup = useSaveProductLinkGroup();
    const deleteGroup = useDeleteProductLinkGroup();
    const busy = saveGroup.isPending || deleteGroup.isPending;
    const [draft, setDraft] = useState<Product[]>([]);

    const quickViews = useProductQuickViews<Product>({
        index: linkIndex,
        productsBySku,
        toFanItem: productToFanItem,
        onOpenProduct: onOpenProduct,
    });

    const reportUnknown = (codes: string[]) => showToast(`Δεν βρέθηκαν κωδικοί: ${codes.join(', ')}`, 'warning');
    const reportError = (error: unknown) => showToast(`Η αλλαγή του σετ απέτυχε: ${error instanceof Error ? error.message : String(error)}`, 'error');

    const saveMembers = async (groupId: string | null, members: string[], previous: string[], successMessage: string) => {
        try {
            await saveGroup.mutateAsync({ groupId, skus: members, previousSkus: previous });
            showToast(successMessage, 'success');
            return true;
        } catch (error) {
            reportError(error);
            return false;
        }
    };

    const createSet = async () => {
        const members = [sku, ...draft.map((product) => product.sku).filter((member) => member !== sku)];
        if (members.length < 2) return;
        const ok = await saveMembers(null, members, [], `Δημιουργήθηκε σετ: ${members.join(' · ')}`);
        if (ok) setDraft([]);
    };

    const addToSet = (groupId: string, current: string[]) => async (picked: Product[]) => {
        const additions = picked.map((product) => product.sku).filter((member) => !current.includes(member));
        if (additions.length === 0) return;
        await saveMembers(groupId, [...current, ...additions], current, `Προστέθηκαν στο σετ: ${additions.join(', ')}`);
    };

    const removeFromSet = async (groupId: string, current: string[], member: string) => {
        const remaining = current.filter((other) => other !== member);
        const dissolves = remaining.length < 2;
        const confirmed = await confirm({
            title: dissolves ? 'Κατάργηση σετ' : 'Αφαίρεση από σετ',
            message: dissolves
                ? `Με την αφαίρεση του ${member} το σετ μένει με έναν κωδικό και θα καταργηθεί. Συνέχεια;`
                : `Αφαίρεση του ${member} από το σετ ${current.join(' · ')};`,
            confirmText: dissolves ? 'Κατάργηση σετ' : 'Αφαίρεση',
            isDestructive: true,
        });
        if (!confirmed) return;
        await saveMembers(groupId, remaining, current, dissolves ? 'Το σετ καταργήθηκε.' : `Ο ${member} αφαιρέθηκε από το σετ.`);
    };

    const removeSet = async (groupId: string, current: string[]) => {
        const confirmed = await confirm({
            title: 'Διαγραφή σετ',
            message: `Διαγραφή του σετ ${current.join(' · ')}; Οι κωδικοί δεν επηρεάζονται, μόνο η σύνδεσή τους.`,
            confirmText: 'Διαγραφή σετ',
            isDestructive: true,
        });
        if (!confirmed) return;
        try {
            await deleteGroup.mutateAsync({ groupId, skus: current });
            showToast('Το σετ διαγράφηκε.', 'success');
        } catch (error) {
            reportError(error);
        }
    };

    const draftExclude = useMemo(() => new Set([sku, ...draft.map((product) => product.sku)]), [sku, draft]);

    return (
        <div className="space-y-8 animate-in fade-in">
            <DetailsSection
                                icon={Link2}
                title="Συνδεδεμένα προϊόντα"
                subtitle="Κωδικοί που πωλούνται μαζί ως σετ. Εμφανίζονται στο Μητρώο, στις Συλλογές, στις παραγγελίες και στις προσφορές."
                actions={sets.length > 0 ? (
                    <DetailsButton icon={GalleryHorizontalEnd} onClick={(event) => quickViews.openLinks(sku, event.currentTarget)}>Βεντάλια</DetailsButton>
                ) : undefined}
            >
                {sets.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-sm text-slate-500">
                        Ο {sku} δεν ανήκει σε κανένα σετ ακόμη. Δημιουργήστε ένα παρακάτω.
                    </p>
                ) : (
                    <div className="divide-y divide-slate-200">
                        {sets.map((set, setIndex) => {
                            const exclude = new Set(set.skus);
                            return (
                                <div key={set.groupId} className="py-5 first:pt-0 last:pb-0">
                                    <div className="mb-3 flex items-center justify-between gap-2">
                                        <div className="text-sm font-semibold text-slate-900">
                                            Σετ {formatNumber(setIndex + 1)} · {formatCount(set.skus.length, 'κωδικός', 'κωδικοί')}
                                        </div>
                                        <button
                                            type="button"
                                            disabled={busy}
                                            onClick={() => removeSet(set.groupId, set.skus)}
                                            className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-red-700 transition-colors hover:bg-red-50 disabled:opacity-40"
                                        >
                                            <Trash2 size={12} /> Διαγραφή σετ
                                        </button>
                                    </div>
                                    <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
                                        {set.skus.map((member) => {
                                            const product = productsBySku.get(member);
                                            const isCurrent = member === sku;
                                            return (
                                                <div key={member} className={`group relative overflow-hidden rounded-xl border bg-white ${isCurrent ? 'border-laurel-500 ring-2 ring-laurel-500/20' : 'border-slate-200'}`}>
                                                    <div className="relative aspect-square border-b border-slate-100 bg-white">
                                                        {product?.image_url
                                                            ? <ProductPhoto sku={member} src={product.image_url} alt={member} loading="lazy" className="h-full w-full object-cover" />
                                                            : <div className="flex h-full items-center justify-center text-slate-300"><ImageIcon size={28} /></div>}
                                                        {isCurrent && <span className="absolute left-2 top-2 rounded-full bg-ink/80 px-2 py-0.5 text-[11px] font-semibold text-white">Τρέχον</span>}
                                                        {product?.image_url && (
                                                            <button
                                                                type="button"
                                                                aria-label={`Μεγέθυνση ${member}`}
                                                                onClick={() => quickViews.openZoom(
                                                                    set.skus.map((other) => ({ sku: other, imageUrl: productsBySku.get(other)?.image_url ?? null, label: productsBySku.get(other)?.category })),
                                                                    set.skus.indexOf(member),
                                                                )}
                                                                className="absolute bottom-2 right-2 flex h-8 w-8 items-center justify-center rounded-full bg-ink/75 text-white opacity-0 transition group-hover:opacity-100 [@media(hover:none)]:opacity-100"
                                                            >
                                                                <ZoomIn size={14} />
                                                            </button>
                                                        )}
                                                        <button
                                                            type="button"
                                                            disabled={busy}
                                                            aria-label={`Αφαίρεση ${member} από το σετ`}
                                                            title="Αφαίρεση από το σετ"
                                                            onClick={() => removeFromSet(set.groupId, set.skus, member)}
                                                            className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-full bg-white/90 text-slate-500 opacity-0 transition hover:bg-red-50 hover:text-red-600 group-hover:opacity-100 disabled:opacity-30 [@media(hover:none)]:opacity-100"
                                                        >
                                                            <X size={14} />
                                                        </button>
                                                    </div>
                                                    <div className="space-y-0.5 px-2.5 py-2">
                                                        <div className="text-sm"><SkuColorizedText sku={member} suffix="" gender={product?.gender} masterClassName="text-slate-800" /></div>
                                                        <div className="truncate text-xs text-slate-500">{product?.category || 'Άγνωστος κωδικός'}</div>
                                                        {product && (
                                                            <div className="flex items-center justify-between text-[11px] font-semibold">
                                                                <span className="text-slate-700">{product.selling_price > 0 ? formatCurrency(product.selling_price) : '—'}</span>
                                                                {!isCurrent && onOpenProduct && (
                                                                    <button type="button" onClick={() => onOpenProduct(product)} className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900">
                                                                        <ExternalLink size={11} /> Άνοιγμα
                                                                    </button>
                                                                )}
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                    <div className="mt-3">
                                        <SkuPicker
                                            products={sellable}
                                            productsBySku={productsBySku}
                                            exclude={exclude}
                                            disabled={busy}
                                            placeholder="Προσθήκη κωδικού στο σετ (π.χ. SK227 ή BR340-BR344)"
                                            onPick={addToSet(set.groupId, set.skus)}
                                            onUnknown={reportUnknown}
                                        />
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </DetailsSection>

            <DetailsSection icon={Plus} title="Νέο σετ" subtitle={`Ο ${sku} μπορεί να ανήκει σε περισσότερα από ένα σετ.`}>
                <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center rounded-lg bg-laurel-600 px-2.5 py-1 font-mono text-xs font-semibold text-white">{sku}</span>
                        {draft.map((product) => (
                            <span key={product.sku} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white py-1 pl-2.5 pr-1 font-mono text-xs font-semibold text-slate-800">
                                {product.sku}
                                <button type="button" aria-label={`Αφαίρεση ${product.sku}`} onClick={() => setDraft((items) => items.filter((item) => item.sku !== product.sku))} className="rounded-sm p-0.5 hover:bg-slate-100">
                                    <X size={12} />
                                </button>
                            </span>
                        ))}
                        {draft.length === 0 && <span className="text-sm text-slate-500">Προσθέστε τουλάχιστον έναν ακόμη κωδικό.</span>}
                    </div>
                    <SkuPicker
                        products={sellable}
                        productsBySku={productsBySku}
                        exclude={draftExclude}
                        disabled={busy}
                        placeholder="Κωδικοί του σετ (π.χ. BR344, SK227)"
                        onPick={(picked) => setDraft((items) => [...items, ...picked.filter((product) => !items.some((item) => item.sku === product.sku))])}
                        onUnknown={reportUnknown}
                    />
                    <div className="flex justify-end">
                        <DetailsButton size="md" variant="primary" icon={busy ? Spinner : Link2} disabled={busy || draft.length === 0} onClick={createSet} className={busy ? '[&>svg]:animate-spin' : ''}>
                            Δημιουργία σετ ({formatCount(draft.length + 1, 'κωδικός', 'κωδικοί')})
                        </DetailsButton>
                    </div>
                </div>
            </DetailsSection>

            {quickViews.element}
        </div>
    );
}
