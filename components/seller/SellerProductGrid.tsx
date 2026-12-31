import React from 'react';
import type { SellerCatalogProduct } from '../../features/sellerCatalog/types';
import type { CatalogQuery } from '../../features/catalog/catalogSearch';
import CatalogProductGrid from '../catalog/CatalogProductGrid';
import SellerProductView from './SellerProductView';
import { usePriceMode } from '../catalog/priceMode';

interface Props {
    products: SellerCatalogProduct[];
    allProducts?: SellerCatalogProduct[];
    resetKey?: string;
    query?: CatalogQuery | null;
    dense?: boolean;
    header?: (state: { folded: boolean }) => React.ReactNode;
    empty?: React.ReactNode;
    onAddToOrder?: (product: SellerCatalogProduct, variantSuffix?: string) => void;
}

/** Catalogue grid with the seller's product view behind each card. */
export default function SellerProductGrid({ allProducts, ...grid }: Props) {
    const all = allProducts ?? grid.products;
    const { multiplier } = usePriceMode();
    return (
        <CatalogProductGrid
            {...grid}
            allProducts={all}
            priceMultiplier={multiplier}
            renderProduct={({ show, close, ...opened }) => (
                <SellerProductView {...opened} products={all} onSelectProduct={show} onClose={close} onStep={opened.step} onAddToOrder={grid.onAddToOrder} />
            )}
        />
    );
}
