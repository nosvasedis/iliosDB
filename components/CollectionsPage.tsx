import ProductPhoto from './products/ProductPhoto';
import { productTraitTest } from '../utils/skuTraits';
import Spinner from './ui/Spinner';
import { useRestartDraft } from '../hooks/useRestartBlocker';
import { formatNumber } from '../utils/numberFormat';
import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { Collection, Product } from '../types';
import {
    FolderKanban, Plus, Trash2, X, Search, Printer, ScanBarcode,
    PackagePlus, Sparkles, Save, PenTool, ArrowLeft,
    ImageOff, Pencil, Check, ArrowDownAZ, ArrowDownWideNarrow, Database, Link2,
} from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/supabase';
import { invalidateProductsAndCatalog } from '../lib/queryInvalidation';
import { useUI } from './UIProvider';
import { PriceListPrintData } from './PriceListPrintView';
import { generateCollectionDescription } from '../lib/gemini';
import { formatCurrency } from '../utils/pricingEngine';
import ProductDetails from './ProductDetails';
import DesktopPageHeader, { HeaderPrimaryButton } from './DesktopPageHeader';
import { Button, DIALOG, DialogFooter, DialogHeader, IconButton, INPUT, OVERLAY, Panel, SearchField, SegmentedControl } from './ui/kit';
import EmptyState from './ui/EmptyState';
import IliosLoader from './ui/IliosLoader';
import { useEscapeToClose } from '../hooks/useEscapeToClose';
import PageErrorState from './ui/PageErrorState';
import ImageZoomButton from './products/ImageZoomButton';
import LinkedProductsBadge from './products/LinkedProductsBadge';
import LinkedProductsStrip from './products/LinkedProductsStrip';
import { useProductQuickViews } from './products/useProductQuickViews';
import { productToFanItem } from './products/productFanItems';
import { getLinkedSkus, useProductLinkIndex } from '../features/products/productLinks';

interface Props {
    products?: Product[];
    onPrint?: (data: PriceListPrintData) => void;
}

type GallerySort = 'name' | 'size';
type AddMode = 'registry' | 'bulk';

/** Max registry results rendered at once — keeps the picker fast on large catalogs. */
const REGISTRY_LIMIT = 60;
const PREVIEW_IMAGES = 4;

const productCountLabel = (n: number) => `${formatNumber(n)} ${n === 1 ? 'προϊόν' : 'προϊόντα'}`;

const expandSkuRange = (token: string): string[] => {
    const rangeRegex = /^([A-Z-]+)(\d+)([A-Z]*)-([A-Z-]+)(\d+)([A-Z]*)$/i;
    const match = token.match(rangeRegex);

    if (!match) return [token];

    const [, prefix1, num1Str, suffix1, prefix2, num2Str, suffix2] = match;

    if (prefix1.toUpperCase() !== prefix2.toUpperCase() || suffix1.toUpperCase() !== suffix2.toUpperCase()) {
        return [token];
    }

    const start = parseInt(num1Str, 10);
    const end = parseInt(num2Str, 10);

    if (start > end) return [token];

    if (end - start > 1000) return [token];

    const expanded: string[] = [];
    const paddingLength = num1Str.length;
    const shouldPad = num1Str.startsWith('0') || num1Str.length > 1;

    for (let i = start; i <= end; i++) {
        let numPart = i.toString();
        if (shouldPad) {
            numPart = numPart.padStart(paddingLength, '0');
        }
        expanded.push(`${prefix1.toUpperCase()}${numPart}${suffix1.toUpperCase()}`);
    }

    return expanded;
};

/** Where each photo of the mosaic sits: the first one leads, the rest stack beside it. */
const MOSAIC: Record<number, { grid: string; first: string }> = {
    1: { grid: 'grid-cols-1', first: '' },
    2: { grid: 'grid-cols-2', first: '' },
    3: { grid: 'grid-cols-3 grid-rows-2', first: 'col-span-2 row-span-2' },
    4: { grid: 'grid-cols-3 grid-rows-3', first: 'col-span-2 row-span-3' },
};

/** Photo mosaic of a collection. */
function CollectionCover({ images, total }: { images: string[]; total: number }) {
    if (images.length === 0) {
        return (
            <div className="flex h-full flex-col items-center justify-center gap-2 bg-slate-100 text-slate-500">
                {total === 0 ? <FolderKanban size={26} aria-hidden /> : <ImageOff size={24} aria-hidden />}
                <span className="text-sm">{total === 0 ? 'Κενή συλλογή' : 'Χωρίς φωτογραφίες'}</span>
            </div>
        );
    }

    const layout = MOSAIC[images.length];
    return (
        <div className={`grid h-full gap-0.5 ${layout.grid}`}>
            {images.map((src, i) => (
                <div key={i} className={`min-h-0 min-w-0 overflow-hidden bg-slate-100 ${i === 0 ? layout.first : ''}`}>
                    <img src={src} alt="" loading="lazy" className="h-full w-full object-cover" />
                </div>
            ))}
        </div>
    );
}

export default function CollectionsPage({ products: allProducts, onPrint }: Props) {
    const queryClient = useQueryClient();
    const { showToast, confirm } = useUI();
    const { data: collections, isLoading: loadingCollections, isError, error } = useQuery<Collection[]>({ queryKey: ['collections'], queryFn: api.getCollections });
    const { data: materials } = useQuery({ queryKey: ['materials'], queryFn: api.getMaterials });
    const { data: molds } = useQuery({ queryKey: ['molds'], queryFn: api.getMolds });
    const { data: settings } = useQuery({ queryKey: ['settings'], queryFn: api.getSettings });

    // Selection is stored by id so the workspace always reflects the latest query data.
    const [selectedId, setSelectedId] = useState<number | null>(null);

    // Gallery
    const [gallerySearch, setGallerySearch] = useState('');
    const [gallerySort, setGallerySort] = useState<GallerySort>('name');
    const [newCollectionName, setNewCollectionName] = useState('');
    const [isCreating, setIsCreating] = useState(false);

    // Workspace
    const [railSearch, setRailSearch] = useState('');
    const [collectionSearch, setCollectionSearch] = useState('');
    const [isRenaming, setIsRenaming] = useState(false);
    const [renameValue, setRenameValue] = useState('');

    // Add products
    const [addPanelOpen, setAddPanelOpen] = useState(false);
    const [addMode, setAddMode] = useState<AddMode>('registry');
    const [registrySearch, setRegistrySearch] = useState('');
    const [bulkSkus, setBulkSkus] = useState('');
    const [isBulkAdding, setIsBulkAdding] = useState(false);
    const [pendingSkus, setPendingSkus] = useState<Set<string>>(() => new Set());

    // Description & AI
    const [isDescModalOpen, setIsDescModalOpen] = useState(false);
    const [collectionDesc, setCollectionDesc] = useState('');
    const [aiGuidance, setAiGuidance] = useState('');
    const [isGeneratingDesc, setIsGeneratingDesc] = useState(false);

    // Product details
    const [viewProduct, setViewProduct] = useState<Product | null>(null);
    useRestartDraft('Συλλογή', { newCollectionName, renameValue: isRenaming ? renameValue : '', bulkSkus: addPanelOpen ? bulkSkus : '', pendingSkus: [...pendingSkus], collectionDesc: isDescModalOpen ? collectionDesc : '', aiGuidance: isDescModalOpen ? aiGuidance : '' }, { busy: isBulkAdding || isGeneratingDesc });


    const workspaceScrollRef = useRef<HTMLDivElement>(null);
    const registrySearchRef = useRef<HTMLInputElement>(null);

    const collectionList = collections || [];
    const selectedCollection = useMemo(
        () => (selectedId == null ? null : collectionList.find((c) => c.id === selectedId) || null),
        [collectionList, selectedId],
    );

    // Reset workspace state whenever the open collection changes
    useEffect(() => {
        setCollectionSearch('');
        setRegistrySearch('');
        setIsRenaming(false);
        workspaceScrollRef.current?.scrollTo({ top: 0 });
    }, [selectedId]);

    // A deleted (or vanished) collection drops the workspace back to the gallery
    useEffect(() => {
        if (selectedId != null && collections && !selectedCollection) {
            setSelectedId(null);
            setAddPanelOpen(false);
        }
    }, [collections, selectedCollection, selectedId]);

    // Focus the registry search when the add panel opens
    useEffect(() => {
        if (addPanelOpen && addMode === 'registry') {
            const t = setTimeout(() => registrySearchRef.current?.focus(), 80);
            return () => clearTimeout(t);
        }
    }, [addPanelOpen, addMode]);

    // Escape closes the innermost open layer (product details handles its own)
    const handleEscape = useCallback(() => {
        if (isDescModalOpen) setIsDescModalOpen(false);
        else if (addPanelOpen) setAddPanelOpen(false);
    }, [isDescModalOpen, addPanelOpen]);
    useEscapeToClose(handleEscape, !!viewProduct || (!isDescModalOpen && !addPanelOpen));

    // ── Derived data ──────────────────────────────────────────────────────

    const collectionStats = useMemo(() => {
        const map = new Map<number, { images: string[]; total: number }>();
        (allProducts || []).forEach((p) => {
            (p.collections || []).forEach((id) => {
                const entry = map.get(id) || { images: [], total: 0 };
                entry.total += 1;
                if (entry.images.length < PREVIEW_IMAGES && p.image_url) entry.images.push(p.image_url);
                map.set(id, entry);
            });
        });
        return map;
    }, [allProducts]);

    const countOf = useCallback((id: number) => collectionStats.get(id)?.total || 0, [collectionStats]);

    const productsInAnyCollection = useMemo(
        () => (allProducts || []).filter((p) => (p.collections || []).length > 0).length,
        [allProducts],
    );

    const sortedCollections = useMemo(() => {
        const list = [...collectionList];
        if (gallerySort === 'size') {
            list.sort((a, b) => countOf(b.id) - countOf(a.id) || a.name.localeCompare(b.name, 'el'));
        } else {
            list.sort((a, b) => a.name.localeCompare(b.name, 'el', { numeric: true }));
        }
        return list;
    }, [collectionList, gallerySort, countOf]);

    const filterCollections = (list: Collection[], term: string) => {
        const q = term.trim().toLowerCase();
        if (!q) return list;
        return list.filter((c) => c.name.toLowerCase().includes(q) || (c.description || '').toLowerCase().includes(q));
    };

    const galleryCollections = useMemo(() => filterCollections(sortedCollections, gallerySearch), [sortedCollections, gallerySearch]);
    const railCollections = useMemo(() => filterCollections(sortedCollections, railSearch), [sortedCollections, railSearch]);

    const productsInSelectedCollection = useMemo(() => {
        if (!selectedCollection || !allProducts) return [];
        return allProducts
            .filter((p) => p.collections?.includes(selectedCollection.id))
            .sort((a, b) => a.sku.localeCompare(b.sku, undefined, { numeric: true }));
    }, [selectedCollection, allProducts]);

    // Συνδεδεμένα Προϊόντα: set-mates of the collection's products that are not in it yet.
    const linkIndex = useProductLinkIndex(allProducts);
    const productsBySku = useMemo(() => new Map((allProducts || []).map((product) => [product.sku, product])), [allProducts]);
    const quickViews = useProductQuickViews<Product>({
        index: linkIndex,
        productsBySku,
        toFanItem: productToFanItem,
        onOpenProduct: setViewProduct,
    });
    const missingSetMates = useMemo(() => {
        if (!selectedCollection) return [];
        const inCollection = new Set(productsInSelectedCollection.map((product) => product.sku));
        const missing = new Map<string, Product>();
        productsInSelectedCollection.forEach((product) => {
            getLinkedSkus(product.sku, linkIndex).forEach((mate) => {
                const mateProduct = productsBySku.get(mate);
                if (mateProduct && !mateProduct.is_component && !inCollection.has(mate)) missing.set(mate, mateProduct);
            });
        });
        return [...missing.values()].sort((a, b) => a.sku.localeCompare(b.sku, undefined, { numeric: true }));
    }, [selectedCollection, productsInSelectedCollection, linkIndex, productsBySku]);
    const [isAddingSetMates, setIsAddingSetMates] = useState(false);

    const visibleCollectionProducts = useMemo(() => {
        const q = collectionSearch.trim().toLowerCase();
        if (!q) return productsInSelectedCollection;
        const hasTraits = productTraitTest(q);
        return productsInSelectedCollection.filter((p) => hasTraits ? hasTraits(p) :
            p.sku.toLowerCase().includes(q)
            || (p.category || '').toLowerCase().includes(q)
            || (p.description || '').toLowerCase().includes(q)
        );
    }, [productsInSelectedCollection, collectionSearch]);

    const availableProducts = useMemo(() => {
        if (!allProducts || !selectedCollection) return [];
        const q = registrySearch.trim().toLowerCase();
        const hasTraits = productTraitTest(q);
        return allProducts.filter((p) =>
            !p.collections?.includes(selectedCollection.id) &&
            (!q || (hasTraits ? hasTraits(p) : p.sku.toLowerCase().includes(q) || (p.category || '').toLowerCase().includes(q)))
        ).sort((a, b) => a.sku.localeCompare(b.sku, undefined, { numeric: true }));
    }, [allProducts, selectedCollection, registrySearch]);

    const visibleAvailableProducts = useMemo(() => availableProducts.slice(0, REGISTRY_LIMIT), [availableProducts]);

    // ── Actions ───────────────────────────────────────────────────────────

    const openCollection = (id: number) => {
        setSelectedId(id);
        setAddPanelOpen(false);
    };

    const backToGallery = () => {
        setSelectedId(null);
        setAddPanelOpen(false);
    };

    const handleCreateCollection = async () => {
        const name = newCollectionName.trim();
        if (!name || isCreating) return;
        setIsCreating(true);
        try {
            await api.saveCollection(name);
            await queryClient.invalidateQueries({ queryKey: ['collections'] });
            const list = queryClient.getQueryData<Collection[]>(['collections']) || [];
            const created = [...list].reverse().find((c) => c.name === name) || list[list.length - 1];
            setNewCollectionName('');
            if (created) {
                setSelectedId(created.id);
                setAddMode('registry');
                setAddPanelOpen(true);
            }
            showToast("Η συλλογή δημιουργήθηκε.", "success");
        } catch (e) {
            console.error(e);
            showToast("Σφάλμα δημιουργίας.", "error");
        } finally {
            setIsCreating(false);
        }
    };

    const handleDeleteCollection = async (collection: Collection) => {
        const yes = await confirm({
            title: 'Διαγραφή Συλλογής',
            message: `Είστε σίγουροι ότι θέλετε να διαγράψετε τη συλλογή «${collection.name}»; Τα προϊόντα δεν θα διαγραφούν.`,
            isDestructive: true,
            confirmText: 'Διαγραφή'
        });

        if (yes) {
            try {
                await api.deleteCollection(collection.id);
                queryClient.invalidateQueries({ queryKey: ['collections'] });
                if (selectedId === collection.id) backToGallery();
                showToast("Η συλλογή διαγράφηκε.", "info");
            } catch (e) {
                console.error(e);
                showToast("Σφάλμα διαγραφής.", "error");
            }
        }
    };

    const startRename = () => {
        if (!selectedCollection) return;
        setRenameValue(selectedCollection.name);
        setIsRenaming(true);
    };

    const handleRename = async () => {
        if (!selectedCollection) return;
        const name = renameValue.trim();
        if (!name || name === selectedCollection.name) {
            setIsRenaming(false);
            return;
        }
        try {
            await api.updateCollection(selectedCollection.id, { name });
            await queryClient.invalidateQueries({ queryKey: ['collections'] });
            setIsRenaming(false);
            showToast("Η συλλογή μετονομάστηκε.", "success");
        } catch (e) {
            console.error(e);
            showToast("Σφάλμα μετονομασίας.", "error");
        }
    };

    const handleToggleProduct = async (sku: string, collectionId: number) => {
        const product = allProducts?.find(p => p.sku === sku);
        if (!product || pendingSkus.has(sku)) return;

        const currentCollections = product.collections || [];
        const isInCollection = currentCollections.includes(collectionId);
        const newCollections = isInCollection
            ? currentCollections.filter(id => id !== collectionId)
            : [...currentCollections, collectionId];

        setPendingSkus((prev) => new Set(prev).add(sku));
        try {
            await api.setProductCollections(sku, newCollections);
            await invalidateProductsAndCatalog(queryClient);
        } catch (e) {
            console.error(e);
            showToast(isInCollection ? "Σφάλμα αφαίρεσης." : "Σφάλμα προσθήκης.", "error");
        } finally {
            setPendingSkus((prev) => {
                const next = new Set(prev);
                next.delete(sku);
                return next;
            });
        }
    };

    const handleAddSetMates = async (skus: string[]) => {
        if (!selectedCollection || skus.length === 0 || isAddingSetMates) return;
        setIsAddingSetMates(true);
        try {
            await api.addProductsToCollection(skus.map((sku) => ({ product_sku: sku, collection_id: selectedCollection.id })));
            await invalidateProductsAndCatalog(queryClient);
            showToast(skus.length === 1 ? `Προστέθηκε ο ${skus[0]} για να ολοκληρωθεί το σετ.` : `Προστέθηκαν ${formatNumber(skus.length)} κωδικοί για να ολοκληρωθούν τα σετ.`, 'success');
        } catch (e) {
            console.error(e);
            showToast('Σφάλμα προσθήκης των συνδεδεμένων προϊόντων.', 'error');
        } finally {
            setIsAddingSetMates(false);
        }
    };

    const handleBulkAdd = async () => {
        if (!selectedCollection || !allProducts || !bulkSkus.trim()) return;

        setIsBulkAdding(true);
        const lines = bulkSkus.split(/[\n, ]+/).filter(x => x.trim().length > 0);

        const expandedSkus: string[] = [];
        lines.forEach(token => {
            const result = expandSkuRange(token.trim().toUpperCase());
            expandedSkus.push(...result);
        });

        let foundCount = 0;
        let notFoundCount = 0;
        const newAssociations: { product_sku: string, collection_id: number }[] = [];

        try {
            const uniqueSkus = Array.from(new Set(expandedSkus));

            for (const sku of uniqueSkus) {
                const product = allProducts.find(p => p.sku === sku);

                if (product) {
                    foundCount++;
                    if (!product.collections?.includes(selectedCollection.id)) {
                        newAssociations.push({ product_sku: sku, collection_id: selectedCollection.id });
                    }
                } else {
                    notFoundCount++;
                }
            }

            if (newAssociations.length > 0) {
                await api.addProductsToCollection(newAssociations);
                await invalidateProductsAndCatalog(queryClient);
                setBulkSkus('');
                showToast(`Προστέθηκαν ${formatNumber(newAssociations.length)} κωδικοί.`, 'success');
            } else if (foundCount > 0) {
                showToast(`Οι ${formatNumber(foundCount)} κωδικοί βρίσκονται ήδη στη συλλογή.`, 'info');
            }

            if (notFoundCount > 0) {
                showToast(`${formatNumber(notFoundCount)} κωδικοί δεν βρέθηκαν.`, 'warning');
            }

        } catch (e) {
            console.error(e);
            showToast("Σφάλμα κατά την μαζική προσθήκη.", "error");
        } finally {
            setIsBulkAdding(false);
        }
    };

    const handlePrintCollection = () => {
        if (!selectedCollection || !onPrint || !productsInSelectedCollection.length) return;

        const dateStr = new Date().toLocaleDateString('el-GR');

        const items = productsInSelectedCollection.map(p => {
            const variantMap: Record<string, number> = {};
            if (p.variants && p.variants.length > 0) {
                p.variants.forEach(v => {
                    const price = v.selling_price || p.selling_price || 0;
                    if (price > 0) variantMap[v.suffix] = price;
                });
            } else if ((p.selling_price || 0) > 0) {
                variantMap[''] = p.selling_price;
            }

            const priceToSuffixes: Record<number, string[]> = {};
            Object.entries(variantMap).forEach(([suffix, price]) => {
                if (!priceToSuffixes[price]) priceToSuffixes[price] = [];
                priceToSuffixes[price].push(suffix);
            });

            const priceGroups = Object.entries(priceToSuffixes).map(([priceStr, suffixes]) => ({
                price: parseFloat(priceStr),
                suffixes: suffixes.sort()
            })).sort((a, b) => a.price - b.price);

            return {
                skuBase: p.sku,
                category: p.category,
                priceGroups
            };
        }).sort((a, b) => a.skuBase.localeCompare(b.skuBase, undefined, { numeric: true }));

        onPrint({
            title: `Collection: ${selectedCollection.name}`,
            subtitle: `${formatNumber(items.length)} Κωδικοί`,
            date: dateStr,
            items: items
        });
    };

    const openDescModal = () => {
        if (!selectedCollection) return;
        setCollectionDesc(selectedCollection.description || '');
        setAiGuidance('');
        setIsDescModalOpen(true);
    };

    const handleGenerateDescription = async () => {
        if (!selectedCollection || !productsInSelectedCollection.length) {
            showToast("Προσθέστε προϊόντα στη συλλογή πρώτα.", "info");
            return;
        }

        setIsGeneratingDesc(true);
        try {
            const text = await generateCollectionDescription(
                selectedCollection.name,
                productsInSelectedCollection,
                aiGuidance
            );
            setCollectionDesc(text);
            showToast("Η περιγραφή δημιουργήθηκε!", "success");
        } catch (e: any) {
            showToast(`Σφάλμα: ${e.message}`, "error");
        } finally {
            setIsGeneratingDesc(false);
        }
    };

    const handleSaveDescription = async () => {
        if (!selectedCollection) return;
        try {
            await api.updateCollection(selectedCollection.id, { description: collectionDesc });
            await queryClient.invalidateQueries({ queryKey: ['collections'] });
            showToast("Η περιγραφή αποθηκεύτηκε.", "success");
            setIsDescModalOpen(false);
        } catch (e) {
            showToast("Σφάλμα αποθήκευσης.", "error");
        }
    };

    // ── Loading / Error ────────────────────────────────────────────────────

    if (loadingCollections) {
        return <IliosLoader shape="cards" withHeader variant="section" detail="Συλλογές" />;
    }

    if (isError) {
        return (
            <div className="max-w-7xl mx-auto space-y-6">
                <DesktopPageHeader
                    icon={FolderKanban}
                    title="Συλλογές"
                />
                <PageErrorState
                    message="Δεν ήταν δυνατή η φόρτωση των συλλογών."
                    detail={(error as Error)?.message}
                    onRetry={() => queryClient.invalidateQueries({ queryKey: ['collections'] })}
                />
            </div>
        );
    }

    const canPrint = !!onPrint && productsInSelectedCollection.length > 0;
    return (
        <div className="h-[calc(100dvh-4rem)] flex flex-col gap-5">
            {!selectedCollection ? (
                /* ── GALLERY ─────────────────────────────────────────────── */
                <div className="flex min-h-0 flex-1 flex-col gap-5">
                    <DesktopPageHeader
                        icon={FolderKanban}
                        title="Συλλογές"
                        subtitle={`${formatNumber(collectionList.length)} ${collectionList.length === 1 ? 'συλλογή' : 'συλλογές'} · ${formatNumber(productsInAnyCollection)} προϊόντα σε συλλογές`}
                        tail={
                            <form onSubmit={(e) => { e.preventDefault(); handleCreateCollection(); }} className="flex w-full min-w-0 gap-2 sm:w-auto">
                                <input
                                    type="text"
                                    value={newCollectionName}
                                    onChange={(e) => setNewCollectionName(e.target.value)}
                                    placeholder="Όνομα νέας συλλογής..."
                                    aria-label="Όνομα νέας συλλογής"
                                    className={`${INPUT} h-10 min-w-0 sm:w-60`}
                                />
                                <HeaderPrimaryButton icon={Plus} type="submit" disabled={!newCollectionName.trim() || isCreating} aria-busy={isCreating}>
                                    Νέα Συλλογή
                                </HeaderPrimaryButton>
                            </form>
                        }
                    />

                    <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
                        <SearchField
                            label="Αναζήτηση συλλογής"
                            value={gallerySearch}
                            onChange={setGallerySearch}
                            placeholder="Αναζήτηση συλλογής..."
                            className="w-full sm:w-80"
                        />
                        <SegmentedControl<GallerySort>
                            label="Ταξινόμηση συλλογών"
                            value={gallerySort}
                            onChange={setGallerySort}
                            options={[
                                { value: 'name', label: 'Αλφαβητικά', icon: ArrowDownAZ },
                                { value: 'size', label: 'Μέγεθος', icon: ArrowDownWideNarrow },
                            ]}
                        />
                    </div>

                    <div className="custom-scrollbar -mx-1 min-h-0 flex-1 overflow-y-auto pb-2">
                        {galleryCollections.length > 0 ? (
                            <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-x-6 gap-y-8 p-1">
                                {galleryCollections.map((c) => {
                                    const preview = collectionStats.get(c.id) || { images: [], total: 0 };
                                    return (
                                        <button
                                            key={c.id}
                                            type="button"
                                            onClick={() => openCollection(c.id)}
                                            className="group rounded-2xl text-left outline-hidden focus-visible:ring-3 focus-visible:ring-laurel-500/40"
                                        >
                                            <div className="aspect-4/3 overflow-hidden rounded-2xl ring-1 ring-slate-200 transition-shadow group-hover:ring-2 group-hover:ring-laurel-500">
                                                <CollectionCover images={preview.images} total={preview.total} />
                                            </div>
                                            <div className="mt-3 flex items-baseline justify-between gap-3 px-0.5">
                                                <h3 className="font-display min-w-0 truncate text-lg font-bold text-slate-900">{c.name}</h3>
                                                <span className="shrink-0 text-sm tabular-nums text-slate-500">{productCountLabel(preview.total)}</span>
                                            </div>
                                            {c.description && <p className="mt-0.5 line-clamp-2 px-0.5 text-sm text-slate-500">{c.description}</p>}
                                        </button>
                                    );
                                })}
                            </div>
                        ) : (
                            <EmptyState
                                icon={gallerySearch ? Search : FolderKanban}
                                title={gallerySearch ? 'Δεν βρέθηκαν συλλογές.' : 'Δεν υπάρχουν συλλογές ακόμα.'}
                                hint={gallerySearch
                                    ? `Καμία συλλογή δεν ταιριάζει με «${gallerySearch}».`
                                    : 'Γράψτε ένα όνομα στο πεδίο «Νέα συλλογή» επάνω για να ξεκινήσετε.'}
                                action={gallerySearch ? <Button onClick={() => setGallerySearch('')}>Καθαρισμός αναζήτησης</Button> : undefined}
                            />
                        )}
                    </div>
                </div>
            ) : (
                /* ── WORKSPACE ───────────────────────────────────────────── */
                <div className="grid min-h-0 flex-1 grid-cols-1 gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
                    {/* Collections rail — quick switching without leaving the workspace */}
                    <aside className="hidden min-h-0 flex-col border-r border-slate-200 pr-4 lg:flex">
                        <Button variant="quiet" icon={ArrowLeft} onClick={backToGallery} className="justify-start! px-2.5!">Όλες οι συλλογές</Button>
                        <SearchField label="Φίλτρο συλλογών" value={railSearch} onChange={setRailSearch} placeholder="Φίλτρο..." className="my-2 shrink-0" />
                        <nav className="min-h-0 flex-1 space-y-0.5 overflow-y-auto custom-scrollbar" aria-label="Συλλογές">
                            {railCollections.map((c) => {
                                const active = c.id === selectedCollection.id;
                                const count = countOf(c.id);
                                return (
                                    <button
                                        key={c.id}
                                        type="button"
                                        onClick={() => openCollection(c.id)}
                                        aria-current={active ? 'page' : undefined}
                                        className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors ${active
                                            ? 'bg-laurel-100 font-semibold text-slate-900'
                                            : 'text-slate-600 hover:bg-slate-200/60 hover:text-slate-900'
                                        }`}
                                    >
                                        <span className="min-w-0 flex-1 truncate">{c.name}</span>
                                        <span className="shrink-0 text-xs font-medium tabular-nums text-slate-500">{formatNumber(count)}</span>
                                    </button>
                                );
                            })}
                            {railCollections.length === 0 && (
                                <p className="px-2 py-6 text-center text-sm text-slate-500">Καμία συλλογή.</p>
                            )}
                        </nav>
                    </aside>

                    <div ref={workspaceScrollRef} className="min-h-0 min-w-0 space-y-6 overflow-y-auto custom-scrollbar pr-1 pb-2">
                        {/* Collection header: identity + every collection-level action, once */}
                        <header>
                            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
                                <div className="flex min-w-0 flex-1 basis-72 items-center gap-2">
                                    <IconButton icon={ArrowLeft} label="Πίσω στις συλλογές" bordered onClick={backToGallery} className="lg:hidden" />
                                    {isRenaming ? (
                                        <form onSubmit={(e) => { e.preventDefault(); handleRename(); }} className="flex min-w-0 flex-1 items-center gap-2 p-1">
                                            <input
                                                autoFocus
                                                value={renameValue}
                                                onChange={(e) => setRenameValue(e.target.value)}
                                                onKeyDown={(e) => {
                                                    if (e.key === 'Escape') { e.preventDefault(); setIsRenaming(false); }
                                                }}
                                                aria-label="Νέο όνομα συλλογής"
                                                className={`${INPUT} h-11 min-w-0 flex-1 text-xl font-semibold`}
                                            />
                                            <Button type="submit" variant="primary" icon={Check}>Αποθήκευση</Button>
                                            <IconButton icon={X} label="Ακύρωση" onClick={() => setIsRenaming(false)} />
                                        </form>
                                    ) : (
                                        <>
                                            <h1 className="min-w-0 truncate font-display text-2xl font-bold text-slate-900">{selectedCollection.name}</h1>
                                            <IconButton icon={Pencil} size="sm" label="Μετονομασία συλλογής" onClick={startRename} />
                                        </>
                                    )}
                                </div>

                                <div className="flex shrink-0 flex-wrap items-center gap-2">
                                    <IconButton icon={Trash2} danger label="Διαγραφή συλλογής" onClick={() => handleDeleteCollection(selectedCollection)} />
                                    <Button icon={PenTool} onClick={openDescModal}>Περιγραφή</Button>
                                    {onPrint && (
                                        <Button
                                            icon={Printer}
                                            onClick={handlePrintCollection}
                                            disabled={!canPrint}
                                            title={canPrint ? 'Εκτύπωση τιμοκαταλόγου συλλογής' : 'Η συλλογή είναι άδεια'}
                                        >
                                            Εκτύπωση
                                        </Button>
                                    )}
                                    <Button
                                        variant={addPanelOpen ? 'secondary' : 'primary'}
                                        icon={addPanelOpen ? X : PackagePlus}
                                        aria-expanded={addPanelOpen}
                                        aria-controls="add-products-panel"
                                        onClick={() => setAddPanelOpen((v) => !v)}
                                    >
                                        {addPanelOpen ? 'Κλείσιμο προσθήκης' : 'Προσθήκη Προϊόντων'}
                                    </Button>
                                </div>
                            </div>
                            <p className={`mt-1 max-w-3xl text-sm leading-relaxed ${selectedCollection.description ? 'text-slate-700' : 'text-slate-500'}`}>
                                {selectedCollection.description || 'Δεν έχει οριστεί περιγραφή για αυτή τη συλλογή.'}
                            </p>
                        </header>

                        {/* Add products (inline, toggled from the header) */}
                        {addPanelOpen && (
                            <div id="add-products-panel" className="animate-in fade-in duration-200">
                            <Panel
                                flush
                                title="Προσθήκη προϊόντων"
                                actions={
                                    <SegmentedControl<AddMode>
                                        label="Τρόπος προσθήκης"
                                        value={addMode}
                                        onChange={setAddMode}
                                        options={[
                                            { value: 'registry', label: 'Από Μητρώο', icon: Database },
                                            { value: 'bulk', label: 'Μαζική Εισαγωγή', icon: ScanBarcode },
                                        ]}
                                    />
                                }
                            >
                                {addMode === 'registry' ? (
                                    <div className="space-y-3 p-5">
                                        <SearchField skuAware
                                            ref={registrySearchRef}
                                            label="Αναζήτηση στο μητρώο"
                                            placeholder="Αναζήτηση με κωδικό ή κατηγορία..."
                                            value={registrySearch}
                                            onChange={setRegistrySearch}
                                        />
                                        <div className="custom-scrollbar grid max-h-72 grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-1 overflow-y-auto">
                                            {visibleAvailableProducts.map((p) => {
                                                const pending = pendingSkus.has(p.sku);
                                                return (
                                                    <button
                                                        key={p.sku}
                                                        type="button"
                                                        disabled={pending}
                                                        onClick={() => handleToggleProduct(p.sku, selectedCollection.id)}
                                                        title={`Προσθήκη ${p.sku}`}
                                                        className="group flex items-center gap-2.5 rounded-lg p-1.5 text-left transition-colors hover:bg-slate-100 disabled:opacity-60"
                                                    >
                                                        <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-100">
                                                            {p.image_url
                                                                ? <ProductPhoto sku={p.sku} label={p.category} tabIndex={-1} src={p.image_url} alt="" loading="lazy" className="h-full w-full object-cover" />
                                                                : <ImageOff size={14} className="text-slate-400" />}
                                                        </div>
                                                        <div className="min-w-0 flex-1">
                                                            <div className="flex items-center gap-1 truncate font-mono text-sm font-semibold text-slate-900">
                                                                {p.sku}
                                                                {linkIndex.bySku.has(p.sku) && (
                                                                    <span title={`Σετ με: ${getLinkedSkus(p.sku, linkIndex).join(', ')}`} className="text-laurel-600"><Link2 size={12} strokeWidth={2.5} /></span>
                                                                )}
                                                            </div>
                                                            <div className="truncate text-xs text-slate-500">{p.category || '—'}</div>
                                                        </div>
                                                        <span className="shrink-0 pr-1 text-slate-400 transition-colors group-hover:text-slate-900">
                                                            {pending ? <Spinner size={16} /> : <Plus size={16} />}
                                                        </span>
                                                    </button>
                                                );
                                            })}
                                            {availableProducts.length === 0 && (
                                                <div className="col-span-full py-6 text-center text-sm text-slate-500">
                                                    {registrySearch ? 'Δεν βρέθηκαν αποτελέσματα.' : 'Όλα τα προϊόντα του μητρώου βρίσκονται ήδη στη συλλογή.'}
                                                </div>
                                            )}
                                        </div>
                                        {availableProducts.length > REGISTRY_LIMIT && (
                                            <p className="text-xs text-slate-500">
                                                Εμφανίζονται {formatNumber(REGISTRY_LIMIT)} από {formatNumber(availableProducts.length)} — περιορίστε την αναζήτηση ή χρησιμοποιήστε τη μαζική εισαγωγή.
                                            </p>
                                        )}
                                    </div>
                                ) : (
                                    <div className="grid gap-4 p-5 lg:grid-cols-[minmax(0,1fr)_260px]">
                                        <textarea
                                            aria-label="Κωδικοί για μαζική προσθήκη"
                                            value={bulkSkus}
                                            onChange={(e) => setBulkSkus(e.target.value)}
                                            placeholder={`Επικολλήστε κωδικούς (π.χ. από Excel)...\nDA100\nXR2020\nMN050S-MN063S`}
                                            className={`${INPUT} h-36 resize-none font-mono`}
                                        />
                                        <div className="flex flex-col gap-3">
                                            <p className="text-sm text-slate-600">
                                                Διαχωρισμός με κόμμα, κενό ή νέα γραμμή. Υποστηρίζονται και διαστήματα κωδικών, π.χ. <span className="font-mono font-semibold text-slate-700">MN050S-MN063S</span>.
                                            </p>
                                            <Button variant="primary" onClick={handleBulkAdd} disabled={isBulkAdding || !bulkSkus.trim()} className="mt-auto w-full">
                                                {isBulkAdding ? <Spinner size={17} aria-hidden /> : <PackagePlus size={17} aria-hidden />}
                                                {isBulkAdding ? 'Προσθήκη...' : 'Προσθήκη κωδικών'}
                                            </Button>
                                        </div>
                                    </div>
                                )}
                            </Panel>
                            </div>
                        )}

                        <section aria-label="Περιεχόμενα συλλογής">
                            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                                <h2 className="font-display text-lg font-bold tabular-nums text-slate-900">
                                    {collectionSearch
                                        ? `${formatNumber(visibleCollectionProducts.length)} / ${productCountLabel(productsInSelectedCollection.length)}`
                                        : productCountLabel(productsInSelectedCollection.length)}
                                </h2>
                                {productsInSelectedCollection.length > 0 && (
                                    <SearchField skuAware
                                        label="Αναζήτηση στη συλλογή"
                                        value={collectionSearch}
                                        onChange={setCollectionSearch}
                                        placeholder="Αναζήτηση στη συλλογή..."
                                        className="w-full sm:w-64"
                                    />
                                )}
                            </div>

                            {missingSetMates.length > 0 && (
                                <LinkedProductsStrip
                                    className="mb-5"
                                    title={`Λείπουν από τα σετ της συλλογής (${formatNumber(missingSetMates.length)})`}
                                    items={missingSetMates.map((product) => ({
                                        sku: product.sku,
                                        suffix: '',
                                        imageUrl: product.image_url,
                                        gender: product.gender,
                                        aside: <span className="truncate">{product.category}</span>,
                                        onSelect: () => setViewProduct(product),
                                        onAdd: isAddingSetMates ? undefined : () => handleAddSetMates([product.sku]),
                                        addTitle: `Προσθήκη ${product.sku} στη συλλογή`,
                                    }))}
                                    action={(
                                        <Button size="sm" disabled={isAddingSetMates} onClick={() => handleAddSetMates(missingSetMates.map((product) => product.sku))}>
                                            {isAddingSetMates ? <Spinner size={14} aria-hidden /> : <Plus size={14} aria-hidden />}
                                            Προσθήκη όλων
                                        </Button>
                                    )}
                                />
                            )}

                            {visibleCollectionProducts.length > 0 ? (
                                <div className="grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-x-5 gap-y-6 p-1">
                                    {visibleCollectionProducts.map((p) => {
                                        const pending = pendingSkus.has(p.sku);
                                        return (
                                            <div
                                                key={p.sku}
                                                role="button"
                                                tabIndex={0}
                                                onClick={() => setViewProduct(p)}
                                                aria-label={`Άνοιγμα ${p.sku}`}
                                                onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) setViewProduct(p); }}
                                                className={`group cursor-pointer rounded-2xl outline-hidden focus-visible:ring-3 focus-visible:ring-laurel-500/40 ${pending ? 'pointer-events-none opacity-50' : ''}`}
                                            >
                                                <div className="relative mb-2 flex aspect-square items-center justify-center overflow-hidden rounded-2xl bg-slate-100 ring-1 ring-slate-200 transition-shadow group-hover:ring-2 group-hover:ring-laurel-500">
                                                    {p.image_url ? (
                                                        <img src={p.image_url} alt={p.sku} loading="lazy" className="h-full w-full object-cover" />
                                                    ) : (
                                                        <ImageOff size={24} className="text-slate-400" />
                                                    )}
                                                    {linkIndex.bySku.has(p.sku) && (
                                                        <LinkedProductsBadge
                                                            className="absolute left-2 top-2"
                                                            linkedSkus={getLinkedSkus(p.sku, linkIndex)}
                                                            onOpen={(anchor) => quickViews.openLinks(p.sku, anchor)}
                                                        />
                                                    )}
                                                    {p.image_url && (
                                                        <ImageZoomButton
                                                            size="sm"
                                                            className="absolute bottom-2 right-2"
                                                            onZoom={() => quickViews.zoomProduct(p.sku, p.image_url, p.category)}
                                                        />
                                                    )}
                                                </div>
                                                <div className="flex items-start gap-1 pl-0.5">
                                                    <div className="min-w-0 flex-1">
                                                        <p className="truncate font-mono text-sm font-semibold text-slate-900">{p.sku}</p>
                                                        <p className="truncate text-xs text-slate-500">
                                                            {p.category || '—'}
                                                            {(p.variants?.length || 0) > 0 && ` · ${formatNumber(p.variants!.length)} παραλ.`}
                                                        </p>
                                                        <p className={`mt-0.5 text-sm font-semibold tabular-nums ${(p.selling_price || 0) > 0 ? 'text-slate-900' : 'text-amber-700'}`}>
                                                            {(p.selling_price || 0) > 0 ? formatCurrency(p.selling_price) : 'Χωρίς τιμή'}
                                                        </p>
                                                    </div>
                                                    <IconButton
                                                        icon={pending ? Spinner : X}
                                                        size="sm"
                                                        danger
                                                        label={`Αφαίρεση ${p.sku} από τη συλλογή`}
                                                        onClick={(e) => { e.stopPropagation(); handleToggleProduct(p.sku, selectedCollection.id); }}
                                                    />
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            ) : (
                                <EmptyState
                                    icon={collectionSearch ? Search : PackagePlus}
                                    title={collectionSearch ? 'Δεν βρέθηκαν προϊόντα.' : 'Η συλλογή είναι άδεια.'}
                                    hint={collectionSearch
                                        ? 'Δοκιμάστε άλλη αναζήτηση.'
                                        : 'Πατήστε «Προσθήκη Προϊόντων» επάνω για να επιλέξετε από το μητρώο ή να επικολλήσετε κωδικούς.'}
                                />
                            )}
                        </section>
                    </div>
                </div>
            )}

            {/* DESCRIPTION / AI MODAL */}
            {isDescModalOpen && selectedCollection && (
                <div
                    className={`fixed inset-0 z-100 flex items-center justify-center p-4 ${OVERLAY}`}
                    onMouseDown={(e) => { if (e.target === e.currentTarget) setIsDescModalOpen(false); }}
                >
                    <div role="dialog" aria-modal="true" aria-labelledby="collection-desc-title" className={`${DIALOG} w-full max-w-2xl`}>
                        <DialogHeader icon={PenTool} title="Περιγραφή Συλλογής" titleId="collection-desc-title" description={selectedCollection.name} onClose={() => setIsDescModalOpen(false)} />

                        <div className="flex-1 space-y-6 overflow-y-auto p-5">
                            <div>
                                <label htmlFor="collection-desc-text" className="mb-1.5 block text-xs font-semibold text-slate-600">Κείμενο Περιγραφής</label>
                                <textarea
                                    id="collection-desc-text"
                                    value={collectionDesc}
                                    onChange={(e) => setCollectionDesc(e.target.value)}
                                    className={`${INPUT} h-48 resize-none text-base leading-relaxed`}
                                    placeholder="Γράψτε εδώ ή χρησιμοποιήστε το AI..."
                                />
                            </div>

                            <div className="border-t border-slate-200 pt-4">
                                <label htmlFor="collection-desc-ai" className="mb-1.5 block text-xs font-semibold text-slate-600">Δημιουργία με AI</label>
                                <form onSubmit={(e) => { e.preventDefault(); handleGenerateDescription(); }} className="flex gap-2">
                                    <input
                                        id="collection-desc-ai"
                                        type="text"
                                        value={aiGuidance}
                                        onChange={(e) => setAiGuidance(e.target.value)}
                                        placeholder="Ύφος, π.χ. 'Καλοκαιρινή διάθεση', 'Πολυτέλεια', 'Minimal'..."
                                        className={`${INPUT} h-10 min-w-0 flex-1`}
                                    />
                                    <Button type="submit" disabled={isGeneratingDesc || productsInSelectedCollection.length === 0}>
                                        {isGeneratingDesc ? <Spinner size={16} aria-hidden /> : <Sparkles size={16} aria-hidden />}
                                        {isGeneratingDesc ? 'Δημιουργία...' : 'Δημιουργία'}
                                    </Button>
                                </form>
                                <p className="mt-1.5 text-xs text-slate-500">
                                    {productsInSelectedCollection.length > 0
                                        ? `Το AI θα αναλύσει τα ${formatNumber(productsInSelectedCollection.length)} προϊόντα της συλλογής για να γράψει το κείμενο.`
                                        : 'Προσθέστε προϊόντα στη συλλογή για να χρησιμοποιήσετε το AI.'}
                                </p>
                            </div>
                        </div>

                        <DialogFooter>
                            <Button onClick={() => setIsDescModalOpen(false)}>Ακύρωση</Button>
                            <Button variant="primary" icon={Save} onClick={handleSaveDescription}>Αποθήκευση</Button>
                        </DialogFooter>
                    </div>
                </div>
            )}

            {/* PRODUCT DETAILS MODAL */}
            {quickViews.element}

            {viewProduct && settings && materials && molds && (
                <ProductDetails
                    key={viewProduct.sku}
                    onOpenProduct={setViewProduct}
                    product={viewProduct}
                    allProducts={allProducts || []}
                    allMaterials={materials}
                    onClose={() => setViewProduct(null)}
                    setPrintItems={() => {}}
                    settings={settings}
                    collections={collections || []}
                    allMolds={molds}
                />
            )}
        </div>
    );
}
