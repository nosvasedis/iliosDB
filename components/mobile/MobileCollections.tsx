import { productTraitTest } from '../../utils/skuTraits';
import { formatCount, formatNumber } from '../../utils/numberFormat';

import React, { useState, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/supabase';
import { invalidateProductsAndCatalog } from '../../lib/queryInvalidation';
import { Collection, Product } from '../../types';
import { Check, FolderKanban, ImageIcon, Plus, Trash2, X } from 'lucide-react';
import { useUI } from '../UIProvider';
import MobileProductDetails from './MobileProductDetails';
import MobileScreenHeader from './MobileScreenHeader';
import MobileSheet from './MobileSheet';
import { FIELD_INPUT } from '../customers/customerUi';
import SkuColorizedText from '../SkuColorizedText';
import EmptyState from '../ui/EmptyState';
import IliosLoader from '../ui/IliosLoader';
import { Button, Field, IconButton, SearchField } from '../ui/kit';
import LinkedProductsBadge from '../products/LinkedProductsBadge';
import LinkedProductsStrip from '../products/LinkedProductsStrip';
import { useProductQuickViews } from '../products/useProductQuickViews';
import { productToFanItem } from '../products/productFanItems';
import { getLinkedSkus, useProductLinkIndex } from '../../features/products/productLinks';

export default function MobileCollections() {
    const { data: collections } = useQuery({ queryKey: ['collections'], queryFn: api.getCollections });
    const { data: products } = useQuery({ queryKey: ['products'], queryFn: api.getProducts });
    const { data: warehouses } = useQuery({ queryKey: ['warehouses'], queryFn: api.getWarehouses });
    const queryClient = useQueryClient();
    const { showToast, confirm } = useUI();

    const [showCreate, setShowCreate] = useState(false);
    const [isCreating, setIsCreating] = useState(false);
    const [selectedCollection, setSelectedCollection] = useState<Collection | null>(null);
    const [newCollectionName, setNewCollectionName] = useState('');
    const [search, setSearch] = useState('');
    const [showFullDesc, setShowFullDesc] = useState(false);
    const [viewProduct, setViewProduct] = useState<Product | null>(null);

    const handleCreate = async () => {
        if (!newCollectionName.trim() || isCreating) return;
        setIsCreating(true);
        try {
            await api.saveCollection(newCollectionName.trim());
            queryClient.invalidateQueries({ queryKey: ['collections'] });
            setNewCollectionName('');
            setShowCreate(false);
            showToast("Η συλλογή δημιουργήθηκε.", "success");
        } catch (e) {
            showToast("Σφάλμα δημιουργίας.", "error");
        } finally {
            setIsCreating(false);
        }
    };

    const handleDelete = async (collection: Collection) => {
        if (await confirm({
            title: 'Διαγραφή Συλλογής',
            message: `Είστε σίγουροι ότι θέλετε να διαγράψετε τη συλλογή «${collection.name}»; Τα προϊόντα δεν θα διαγραφούν.`,
            confirmText: 'Διαγραφή',
            isDestructive: true,
        })) {
            try {
                await api.deleteCollection(collection.id);
                queryClient.invalidateQueries({ queryKey: ['collections'] });
            } catch (e) {
                showToast("Σφάλμα διαγραφής.", "error");
            }
        }
    };

    const toggleProduct = async (sku: string) => {
        if (!selectedCollection || !products) return;
        const product = products.find(p => p.sku === sku);
        if (!product) return;

        const currentIds = product.collections || [];
        const newIds = currentIds.includes(selectedCollection.id)
            ? currentIds.filter(id => id !== selectedCollection.id)
            : [...currentIds, selectedCollection.id];
        
        await api.setProductCollections(sku, newIds);
        invalidateProductsAndCatalog(queryClient);
    };

    const collectionProducts = useMemo(() => {
        if (!selectedCollection || !products) return [];
        return products.filter(p => p.collections?.includes(selectedCollection.id));
    }, [selectedCollection, products]);

    const availableProducts = useMemo(() => {
        if (!products || !search) return [];
        return products.filter(p => productTraitTest(search)?.(p) ?? (p.sku.toLowerCase().includes(search.toLowerCase()) || p.category.toLowerCase().includes(search.toLowerCase()))).slice(0, 20);
    }, [products, search]);

    // Συνδεδεμένα Προϊόντα: set-mates of the collection's products that are missing from it.
    const linkIndex = useProductLinkIndex(products);
    const productsBySku = useMemo(() => new Map((products || []).map((product) => [product.sku, product])), [products]);
    const quickViews = useProductQuickViews<Product>({
        index: linkIndex,
        productsBySku,
        toFanItem: productToFanItem,
        onOpenProduct: setViewProduct,
    });
    const missingSetMates = useMemo(() => {
        const inCollection = new Set(collectionProducts.map((product) => product.sku));
        const missing = new Map<string, Product>();
        collectionProducts.forEach((product) => {
            getLinkedSkus(product.sku, linkIndex).forEach((mate) => {
                const mateProduct = productsBySku.get(mate);
                if (mateProduct && !mateProduct.is_component && !inCollection.has(mate)) missing.set(mate, mateProduct);
            });
        });
        return [...missing.values()];
    }, [collectionProducts, linkIndex, productsBySku]);

    const addSetMates = async (skus: string[]) => {
        if (!selectedCollection || skus.length === 0) return;
        try {
            await api.addProductsToCollection(skus.map((sku) => ({ product_sku: sku, collection_id: selectedCollection.id })));
            await invalidateProductsAndCatalog(queryClient);
            showToast(skus.length === 1 ? `Προστέθηκε ο ${skus[0]}.` : `Προστέθηκαν ${formatNumber(skus.length)} κωδικοί.`, 'success');
        } catch (e) {
            showToast('Σφάλμα προσθήκης των συνδεδεμένων προϊόντων.', 'error');
        }
    };

    /** First photo and number of products per collection, for the list. */
    const collectionStats = useMemo(() => {
        const map = new Map<number, { image: string | null; total: number }>();
        (products || []).forEach((product) => {
            (product.collections || []).forEach((id) => {
                const entry = map.get(id) || { image: null, total: 0 };
                map.set(id, { image: entry.image || product.image_url, total: entry.total + 1 });
            });
        });
        return map;
    }, [products]);

    const openCollection = (collection: Collection) => {
        setSelectedCollection(collection);
        setSearch('');
        setShowFullDesc(false);
    };

    return (
        <div className="flex h-full min-h-0 flex-col bg-slate-50">
            <MobileScreenHeader
                icon={FolderKanban}
                title="Συλλογές"
                right={<Button variant="primary" icon={Plus} className="h-11" onClick={() => setShowCreate(true)}>Νέα</Button>}
            />

            <div className="min-h-0 flex-1 overflow-y-auto pt-3">
                {!collections ? (
                    <IliosLoader shape="cards" variant="section" detail="Συλλογές" />
                ) : collections.length === 0 ? (
                    <EmptyState icon={FolderKanban} variant="plain" title="Δεν υπάρχουν συλλογές" hint="Δημιουργήστε μία και προσθέστε κωδικούς." action={<Button className="h-11" icon={Plus} onClick={() => setShowCreate(true)}>Νέα συλλογή</Button>} />
                ) : (
                    <ul className="divide-y divide-slate-100 border-y border-slate-200 bg-white">
                        {collections.map((c) => {
                            const stats = collectionStats.get(c.id);
                            return (
                                <li key={c.id} className="flex items-center pr-2">
                                    <button type="button" onClick={() => openCollection(c)} className="flex min-h-18 min-w-0 flex-1 items-center gap-3 py-2.5 pl-4 pr-2 text-left active:bg-slate-50">
                                        <span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50 text-slate-400">
                                            {stats?.image ? <img src={stats.image} alt="" loading="lazy" className="h-full w-full object-cover" /> : <FolderKanban size={18} aria-hidden />}
                                        </span>
                                        <span className="min-w-0 flex-1">
                                            <span className="block truncate text-base font-semibold text-slate-900">{c.name}</span>
                                            <span className="block text-xs tabular-nums text-slate-500">{formatCount(stats?.total || 0, 'κωδικός', 'κωδικοί')}</span>
                                            {c.description && <span className="block truncate text-xs text-slate-500">{c.description}</span>}
                                        </span>
                                    </button>
                                    <IconButton danger size="lg" icon={Trash2} label={`Διαγραφή συλλογής ${c.name}`} onClick={() => handleDelete(c)} />
                                </li>
                            );
                        })}
                    </ul>
                )}
            </div>

            {showCreate && (
                <MobileSheet
                    icon={FolderKanban}
                    title="Νέα συλλογή"
                    onClose={() => setShowCreate(false)}
                    closeDisabled={isCreating}
                    footer={<Button variant="primary" size="lg" className="w-full" onClick={handleCreate} disabled={!newCollectionName.trim() || isCreating}>{isCreating ? 'Δημιουργία…' : 'Δημιουργία'}</Button>}
                >
                    {/* The name stays if the sheet closes, so nothing typed is lost. */}
                    <Field label="Όνομα συλλογής">
                        <input
                            autoFocus
                            type="text"
                            value={newCollectionName}
                            onChange={e => setNewCollectionName(e.target.value)}
                            onKeyDown={e => { if (e.key === 'Enter') handleCreate(); }}
                            className={FIELD_INPUT}
                        />
                    </Field>
                </MobileSheet>
            )}

            {selectedCollection && (
                <MobileSheet
                    tall
                    icon={FolderKanban}
                    title={selectedCollection.name}
                    description={formatCount(collectionProducts.length, 'κωδικός', 'κωδικοί')}
                    onClose={() => setSelectedCollection(null)}
                    bodyClassName=""
                    toolbar={(
                        <div className="shrink-0 border-b border-slate-200 px-4 py-3">
                            <SearchField skuAware size="lg" label="Προσθήκη κωδικού" placeholder="Προσθήκη κωδικού…" value={search} onChange={setSearch} />
                        </div>
                    )}
                >
                    {search ? (
                        availableProducts.length === 0 ? (
                            <EmptyState icon={ImageIcon} variant="plain" size="compact" title="Δεν βρέθηκε κωδικός" />
                        ) : (
                            <ul className="divide-y divide-slate-100">
                                {availableProducts.map(p => {
                                    const inColl = !!p.collections?.includes(selectedCollection.id);
                                    return (
                                        <li key={p.sku}>
                                            <button type="button" aria-pressed={inColl} onClick={() => toggleProduct(p.sku)} className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left active:bg-slate-50">
                                                <span className="min-w-0 flex-1">
                                                    <SkuColorizedText sku={p.sku} suffix="" gender={p.gender} className="text-sm" />
                                                    <span className="block truncate text-xs text-slate-500">{p.category}</span>
                                                </span>
                                                <span className={`inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold ${inColl ? 'text-emerald-700' : 'text-slate-700'}`}>
                                                    {inColl ? <><Check size={16} aria-hidden /> Στη συλλογή</> : <><Plus size={16} aria-hidden /> Προσθήκη</>}
                                                </span>
                                            </button>
                                        </li>
                                    );
                                })}
                            </ul>
                        )
                    ) : (
                        <>
                            {selectedCollection.description && (
                                <button type="button" aria-expanded={showFullDesc} onClick={() => setShowFullDesc(!showFullDesc)} className="block w-full border-b border-slate-100 px-4 py-3 text-left active:bg-slate-50">
                                    <span className={`text-sm leading-relaxed text-slate-600 ${!showFullDesc ? 'line-clamp-2' : 'block'}`}>{selectedCollection.description}</span>
                                    {!showFullDesc && selectedCollection.description.length > 80 && (
                                        <span className="mt-1 block text-xs font-semibold text-slate-900">Διαβάστε περισσότερα</span>
                                    )}
                                </button>
                            )}

                            {missingSetMates.length > 0 && (
                                <LinkedProductsStrip
                                    compact
                                    className="mx-4 mt-4"
                                    title={`Λείπουν από τα σετ (${formatNumber(missingSetMates.length)})`}
                                    items={missingSetMates.map((product) => ({
                                        sku: product.sku,
                                        suffix: '',
                                        imageUrl: product.image_url,
                                        gender: product.gender,
                                        onSelect: () => setViewProduct(product),
                                        onAdd: () => addSetMates([product.sku]),
                                        addTitle: `Προσθήκη ${product.sku} στη συλλογή`,
                                    }))}
                                    action={<Button className="h-11" onClick={() => addSetMates(missingSetMates.map((product) => product.sku))}>Προσθήκη όλων</Button>}
                                />
                            )}

                            {collectionProducts.length === 0 ? (
                                <EmptyState icon={FolderKanban} variant="plain" title="Η συλλογή είναι κενή." hint="Αναζητήστε έναν κωδικό για να τον προσθέσετε." />
                            ) : (
                                <ul className="divide-y divide-slate-100">
                                    {collectionProducts.map(p => (
                                        <li key={p.sku} className="flex items-center gap-3 py-2 pl-4 pr-2">
                                            <button
                                                type="button"
                                                aria-label={p.image_url ? `Μεγέθυνση φωτογραφίας ${p.sku}` : undefined}
                                                disabled={!p.image_url}
                                                onClick={() => quickViews.zoomProduct(p.sku, p.image_url, p.category)}
                                                className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50 text-slate-400"
                                            >
                                                {p.image_url ? <img src={p.image_url} alt="" loading="lazy" className="h-full w-full object-cover" /> : <ImageIcon size={16} aria-hidden />}
                                            </button>
                                            <button type="button" onClick={() => setViewProduct(p)} className="min-h-12 min-w-0 flex-1 text-left">
                                                <SkuColorizedText sku={p.sku} suffix="" gender={p.gender} className="text-sm" />
                                                <span className="block truncate text-xs text-slate-500">{p.category}</span>
                                            </button>
                                            {linkIndex.bySku.has(p.sku) && (
                                                <LinkedProductsBadge
                                                    tone="light"
                                                    linkedSkus={getLinkedSkus(p.sku, linkIndex)}
                                                    onOpen={(anchor) => quickViews.openLinks(p.sku, anchor)}
                                                />
                                            )}
                                            <IconButton danger size="lg" icon={X} label={`Αφαίρεση ${p.sku} από τη συλλογή`} onClick={() => toggleProduct(p.sku)} />
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </>
                    )}
                </MobileSheet>
            )}

            {quickViews.element}

            {viewProduct && warehouses && (
                <MobileProductDetails
                    product={viewProduct}
                    key={viewProduct.sku}
                    onClose={() => setViewProduct(null)}
                    warehouses={warehouses}
                />
            )}
        </div>
    );
}
