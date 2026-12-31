import React, { useDeferredValue, useMemo, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { matchCatalogVariant, parseCatalogQuery } from '../../features/catalog/catalogSearch';
import { Collection, Product, ProductVariant } from '../../types';
import { useProducts } from '../../hooks/api/useProducts';
import { useCollections } from '../../hooks/api/useCollections';
import IliosLoader from '../ui/IliosLoader';
import { IconButton } from '../ui/kit';
import CatalogHeader, { useCatalogDensity } from '../catalog/CatalogHeader';
import CollectionGallery from '../catalog/CollectionGallery';
import { usePriceMode } from '../catalog/priceMode';
import CatalogProductGrid from '../catalog/CatalogProductGrid';
import { CatalogEmpty, skuCollator } from '../catalog/catalogUi';
import EmployeeProductDetails from './EmployeeProductDetails';
import { sortStoreVariants } from './storeCatalog';

interface Props {
    setPrintItems?: (items: { product: Product; variant?: ProductVariant; quantity: number, format?: 'standard' | 'simple' | 'retail' }[]) => void;
}

interface CollectionSummary {
    collection: Collection;
    products: Product[];
}

export default function EmployeeCollections({ setPrintItems }: Props) {
    const { data: collections, isLoading: loadingCol } = useCollections();
    const { data: products, isLoading: loadingProd } = useProducts();

    const prices = usePriceMode();
    const [selectedId, setSelectedId] = useState<number | null>(null);
    const [searchTerm, setSearchTerm] = useState('');
    const deferredSearch = useDeferredValue(searchTerm.trim());
    const query = useMemo(() => parseCatalogQuery(deferredSearch), [deferredSearch]);
    const [dense, toggleDensity] = useCatalogDensity();

    // One pass over the catalogue for every collection (was one scan per collection card).
    const summaries = useMemo<CollectionSummary[]>(() => {
        const map = new Map<number, CollectionSummary>((collections || []).map((c) => [c.id, { collection: c, products: [] }]));
        (products || []).forEach((p) => {
            if (p.is_component) return;
            p.collections?.forEach((id) => {
                const summary = map.get(id);
                if (!summary) return;
                summary.products.push(p);
            });
        });
        map.forEach((s) => {
            s.products = s.products
                .map((p) => ({ ...p, variants: sortStoreVariants(p.variants || [], p.gender) }))
                .sort((a, b) => skuCollator.compare(a.sku, b.sku));
        });
        return (collections || []).map((c) => map.get(c.id)!);
    }, [collections, products]);

    const selected = selectedId == null ? null : summaries.find((s) => s.collection.id === selectedId) ?? null;
    const filteredProducts = useMemo(
        () => (selected ? selected.products.filter((product) => matchCatalogVariant(product, query, prices.multiplier) >= 0) : []),
        [selected, query, prices.multiplier],
    );

    if ((loadingCol && !collections) || (loadingProd && !products)) return <IliosLoader shape="cards" withHeader variant="section" detail="Συλλογές" className="h-full" />;

    if (selected) {
        const { collection } = selected;
        const back = () => { setSelectedId(null); setSearchTerm(''); };
        return (
            <div className="flex h-full min-h-0 flex-col bg-slate-50">
                <CatalogProductGrid
                    products={filteredProducts}
                    allProducts={products}
                    resetKey={`${collection.id}:${deferredSearch}`}
                    priceMultiplier={prices.multiplier}
                    query={query}
                    dense={dense}
                    header={({ folded }) => (
                        <CatalogHeader
                            leading={<IconButton icon={ArrowLeft} label="Πίσω στις συλλογές" size="lg" onClick={back} className="-ml-2" />}
                            title={collection.name}
                            description={collection.description}
                            count={filteredProducts.length}
                            note={prices.note}
                            search={searchTerm}
                            onSearch={setSearchTerm}
                            placeholder="Αναζήτηση στη συλλογή…"
                            dense={dense}
                            onDensity={toggleDensity}
                            folded={folded}
                        />
                    )}
                    empty={<CatalogEmpty search={deferredSearch} elsewhere={0} hasFilters={false} onDropFilters={() => undefined} onReset={() => setSearchTerm('')} />}
                    renderProduct={({ show, close, step, ...opened }) => (
                        <EmployeeProductDetails {...opened} products={products || []} onSelectProduct={show} onClose={close} onStep={step} setPrintItems={setPrintItems} />
                    )}
                />
            </div>
        );
    }

    return (
        <CollectionGallery
            items={summaries.map(({ collection, products: pieces }) => ({
                id: collection.id,
                name: collection.name,
                description: collection.description,
                count: pieces.length,
                photos: pieces.flatMap((piece) => piece.image_url || []).slice(0, 3),
            }))}
            note={prices.note}
            onSelect={setSelectedId}
        />
    );
}
