import React from 'react';
import { ShoppingBag } from 'lucide-react';
import type { SellerCatalogProduct } from '../../features/sellerCatalog/types';
import CatalogProductView from '../catalog/CatalogProductView';
import { Button } from '../ui/kit';
import { usePriceMode } from '../catalog/priceMode';

interface Props {
    product: SellerCatalogProduct;
    products: SellerCatalogProduct[];
    variantIndex?: number;
    onSelectProduct: (product: SellerCatalogProduct, variantIndex: number) => void;
    onClose: () => void;
    onStep?: (delta: 1 | -1) => void;
    position?: { at: number; of: number };
    onAddToOrder?: (product: SellerCatalogProduct, variantSuffix?: string) => void;
}

/** An opened piece for the seller, at the prices chosen for this visit. */
export default function SellerProductView({ onAddToOrder, ...view }: Props) {
    const { multiplier, label } = usePriceMode();
    return (
        <CatalogProductView
            {...view}
            priceMultiplier={multiplier}
            priceLabel={label}
            actions={onAddToOrder ? (variant) => (
                <Button variant="primary" size="lg" icon={ShoppingBag} className="flex-1" onClick={() => onAddToOrder(view.product, variant?.suffix)}>Προσθήκη στην παραγγελία</Button>
            ) : undefined}
        />
    );
}
