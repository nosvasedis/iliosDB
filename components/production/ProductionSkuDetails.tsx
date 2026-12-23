import React from 'react';
import type { Collection, Material, Product } from '../../types';
import { useSettings } from '../../hooks/api/useSettings';
import { useMolds } from '../../hooks/api/useMolds';
import { usePrint } from '../PrintContext';
import ProductDetails from '../ProductDetails';
import SkuDetailsNotice from './SkuDetailsNotice';

interface Props {
    product: Product;
    initialVariantSuffix?: string;
    products: Product[];
    materials: Material[];
    collections: Collection[];
    onClose: () => void;
}

export default function ProductionSkuDetails({ product, initialVariantSuffix, products, materials, collections, onClose }: Props) {
    const settings = useSettings();
    const molds = useMolds();
    const { setPrintItems } = usePrint();

    if (!settings.data || !molds.data) {
        const failed = settings.isError || molds.isError;
        return <SkuDetailsNotice onClose={onClose} onRetry={failed ? () => { void settings.refetch(); void molds.refetch(); } : undefined} />;
    }

    return (
        <ProductDetails
            product={product}
            initialVariantSuffix={initialVariantSuffix}
            allProducts={products}
            allMaterials={materials}
            collections={collections}
            allMolds={molds.data}
            settings={settings.data}
            setPrintItems={setPrintItems}
            onClose={onClose}
            zIndex={650}
        />
    );
}
