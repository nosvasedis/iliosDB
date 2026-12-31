import React from 'react';
import DesktopOrderBuilder from '../DesktopOrderBuilder';
import IliosLoader from '../ui/IliosLoader';
import { useCustomers } from '../../hooks/api/useOrders';
import { useCollections } from '../../hooks/api/useCollections';
import { Order, Product } from '../../types';
import type { OrderPriceMode } from '../../utils/orderPricing';

interface Props {
    onBack: () => void;
    initialOrder: Order | null;
    products: Product[];
    startPriceMode?: OrderPriceMode;
}

/** The admin desktop order builder, fed with customers/collections only once it opens. */
export default function DesktopOrderBuilderPanel({ onBack, initialOrder, products, startPriceMode }: Props) {
    const { data: customers, isLoading } = useCustomers();
    const { data: collections } = useCollections();

    return (
        <div className="flex h-full min-h-0 flex-col max-lg:overflow-y-auto">
            {isLoading && !customers ? (
                <IliosLoader variant="section" detail="Πελάτες" className="h-full" />
            ) : (
                <DesktopOrderBuilder
                    onBack={onBack}
                    initialOrder={initialOrder}
                    products={products}
                    customers={customers || []}
                    collections={collections || []}
                    startPriceMode={startPriceMode}
                />
            )}
        </div>
    );
}
