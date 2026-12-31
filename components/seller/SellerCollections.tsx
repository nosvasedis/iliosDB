import React, { useState, useMemo, useDeferredValue } from 'react';
import { ArrowLeft } from 'lucide-react';
import { parseCatalogQuery } from '../../features/catalog/catalogSearch';
import {
    buildSellerCollectionSummaries,
    filterSellerCollectionProducts,
} from '../../features/sellerCatalog/selectors';
import {
    SellerCatalogCollection,
    SellerCatalogProduct,
} from '../../features/sellerCatalog/types';
import CatalogHeader, { useCatalogDensity } from '../catalog/CatalogHeader';
import { CatalogEmpty } from '../catalog/catalogUi';
import CollectionGallery from '../catalog/CollectionGallery';
import { IconButton } from '../ui/kit';
import SellerProductGrid from './SellerProductGrid';
import { usePriceMode } from '../catalog/priceMode';

interface Props {
    products: SellerCatalogProduct[];
    collections: SellerCatalogCollection[];
    /** When provided, shows an "Εισαγωγή στην παραγγελία" mode — clicking a variant adds it */
    onAddToOrder?: (product: SellerCatalogProduct, variantSuffix?: string) => void;
}

// ─── Main Component ───────────────────────────────────────────────────────────
export default function SellerCollections({ products, collections, onAddToOrder }: Props) {
    const prices = usePriceMode();
    const summaries = useMemo(
        () => buildSellerCollectionSummaries(collections, products),
        [collections, products],
    );
    const [selectedId, setSelectedId] = useState<number | null>(null);
    const [searchTerm, setSearchTerm] = useState('');
    const deferredSearch = useDeferredValue(searchTerm);
    const [dense, toggleDensity] = useCatalogDensity();
    const query = useMemo(() => parseCatalogQuery(deferredSearch), [deferredSearch]);

    const selected = useMemo(
        () => (selectedId == null ? null : summaries.find((item) => item.collection.id === selectedId) ?? null),
        [selectedId, summaries],
    );

    const filteredProducts = useMemo(
        () => (selected ? filterSellerCollectionProducts(selected.products, deferredSearch, prices.multiplier) : []),
        [selected, deferredSearch, prices.multiplier],
    );

    // ── Collection Products View ───────────────────────────────────────────────
    if (selected) {
        const { collection } = selected;
        const back = () => { setSelectedId(null); setSearchTerm(''); };
        return (
            <div className="flex h-full min-h-0 flex-col bg-slate-50">
                <SellerProductGrid
                    products={filteredProducts}
                    allProducts={products}
                    resetKey={`${collection.id}:${deferredSearch}`}
                    query={query}
                    dense={dense}
                    onAddToOrder={onAddToOrder}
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
                />
            </div>
        );
    }

    // ── Collections List View ──────────────────────────────────────────────────
    return (
        <CollectionGallery
            items={summaries.map(({ collection, products: pieces }) => ({
                id: collection.id,
                name: collection.name,
                description: collection.description,
                count: pieces.length,
                photos: pieces.flatMap((piece) => piece.image_url || []).slice(0, 3),
            }))}
            onSelect={setSelectedId}
        />
    );
}
