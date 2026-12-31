import React from 'react';
import { ShoppingBag, Tag } from 'lucide-react';
import type { Product, ProductVariant } from '../../types';
import { formatNumber } from '../../utils/numberFormat';
import CatalogProductView from '../catalog/CatalogProductView';
import { Button } from '../ui/kit';
import { usePriceMode } from '../catalog/priceMode';

export type StorePrintItem = { product: Product; variant?: ProductVariant; quantity: number; format?: 'standard' | 'simple' | 'retail' };

interface Props {
    product: Product;
    products: Product[];
    variantIndex?: number;
    onSelectProduct: (product: Product, variantIndex: number) => void;
    onClose: () => void;
    onStep?: (delta: 1 | -1) => void;
    position?: { at: number; of: number };
    setPrintItems?: (items: StorePrintItem[]) => void;
}

/** An opened piece for the store: the chosen prices, and the labels of the chosen variant. */
export default function EmployeeProductDetails({ setPrintItems, ...view }: Props) {
    const { product } = view;
    const { multiplier, label } = usePriceMode();
    const print = (variant: ProductVariant | null, format: 'standard' | 'retail') => {
        setPrintItems?.([{ product, variant: variant || undefined, quantity: 1, format }]);
    };
    return (
        <CatalogProductView<Product, ProductVariant>
            {...view}
            priceLabel={label}
            priceMultiplier={multiplier}
            facts={product.sample_qty ? <p className="mt-0.5 text-xs tabular-nums text-slate-500">{formatNumber(product.sample_qty)} στο δειγματολόγιο</p> : null}
            actions={setPrintItems ? (variant) => (
                <>
                    <Button size="lg" icon={Tag} className="flex-1" onClick={() => print(variant, 'standard')} aria-label="Ετικέτα χονδρικής">Ετικέτα χονδρικής</Button>
                    <Button variant="primary" size="lg" icon={ShoppingBag} className="flex-1" onClick={() => print(variant, 'retail')} aria-label="Ετικέτα λιανικής">Ετικέτα λιανικής</Button>
                </>
            ) : undefined}
        />
    );
}
