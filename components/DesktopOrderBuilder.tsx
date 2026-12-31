import React, { useEffect, useRef, useState } from 'react';
import { Product, Customer, Order, Collection } from '../types';
import { ArrowLeft, Columns3, PanelLeftClose, ShoppingCart } from 'lucide-react';
import { useOrderState } from '../hooks/useOrderState';
import { CustomerPanel, OrderTermsPanel } from './OrderBuilder/CustomerPanel';
import { SmartEntryPanel } from './OrderBuilder/SmartEntryPanel';
import { OrderItemsPanel } from './OrderBuilder/OrderItemsPanel';
import BarcodeScanner from './BarcodeScanner';
import DesktopPageHeader from './DesktopPageHeader';
import IliosLoader from './ui/IliosLoader';
import { IconButton, SegmentedControl } from './ui/kit';
import { formatNumber } from '../utils/numberFormat';
import type { OrderPriceMode } from '../utils/orderPricing';

const LAYOUTS = [
    { value: 'entry' as const, label: 'Καταχώρηση', icon: Columns3 },
    { value: 'items' as const, label: 'Εστίαση στη λίστα', icon: PanelLeftClose },
];

interface Props {
    onBack: () => void;
    initialOrder: Order | null;
    products: Product[];
    customers: Customer[];
    collections?: Collection[];
    startPriceMode?: OrderPriceMode;
}

export default function DesktopOrderBuilder({ onBack, initialOrder, products, customers, collections, startPriceMode }: Props) {
    const orderState = useOrderState({ initialOrder, products, customers, collections, onBack, startPriceMode });
    const { state, actions } = orderState;
    const [isItemsExpanded, setIsItemsExpanded] = useState(false);

    const customerLabel = state.isRetailCustomer
        ? (state.retailClientLabel?.trim() || 'Λιανική')
        : state.customerName?.trim();
    const lineCount = state.selectedItems.length;

    // Ctrl/Cmd + S saves the order; the ref keeps the listener stable across renders.
    const saveRef = useRef(actions.handleSaveOrder);
    saveRef.current = actions.handleSaveOrder;
    const isSavingRef = useRef(state.isSaving);
    isSavingRef.current = state.isSaving;
    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's') {
                e.preventDefault();
                if (!isSavingRef.current) void saveRef.current();
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, []);

    return (
        <div className="flex h-full min-h-0 flex-col gap-4">
            <DesktopPageHeader
                icon={ShoppingCart}
                title={state.isEditing ? `Παραγγελία ${state.orderId ?? ''}` : 'Νέα παραγγελία'}
                subtitle={`${customerLabel || 'Χωρίς πελάτη'} · ${formatNumber(lineCount)} ${lineCount === 1 ? 'γραμμή' : 'γραμμές'}`}
                leading={<IconButton icon={ArrowLeft} label="Επιστροφή" bordered onClick={actions.handleBack} />}
                tail={(
                    <SegmentedControl
                        label="Διάταξη"
                        value={isItemsExpanded ? 'items' : 'entry'}
                        options={LAYOUTS}
                        onChange={(layout) => setIsItemsExpanded(layout === 'items')}
                        className="max-lg:hidden"
                    />
                )}
            />

            {/* Two zones: what is being entered, and the running order with its total. */}
            <div
                className={`grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-rows-[minmax(0,1fr)] ${
                    isItemsExpanded
                        ? 'lg:grid-cols-[19rem_minmax(0,1fr)]'
                        : 'lg:grid-cols-[minmax(0,1fr)_minmax(23rem,27rem)] 2xl:grid-cols-[minmax(0,1fr)_minmax(28rem,31rem)]'
                }`}
            >
                <div
                    className={`rounded-2xl border border-slate-200 bg-white lg:min-h-0 lg:overflow-y-auto ${
                        isItemsExpanded ? '' : '2xl:grid 2xl:grid-cols-[19rem_minmax(0,1fr)] 2xl:grid-rows-[auto_1fr]'
                    }`}
                >
                    <CustomerPanel orderState={orderState} className={isItemsExpanded ? '' : '2xl:border-r 2xl:border-slate-100'} />
                    <SmartEntryPanel
                        orderState={orderState}
                        isItemsExpanded={isItemsExpanded}
                        className="border-t border-slate-100 2xl:col-start-2 2xl:row-span-2 2xl:row-start-1 2xl:border-t-0"
                    />
                    <OrderTermsPanel orderState={orderState} className={`border-t border-slate-100 ${isItemsExpanded ? '' : '2xl:border-r'}`} />
                </div>
                <OrderItemsPanel
                    orderState={orderState}
                    onOpenScanner={() => orderState.setters.setShowScanner(true)}
                />
            </div>

            {state.showScanner && (
                <BarcodeScanner
                    onScan={actions.handleScanInOrder}
                    onClose={() => orderState.setters.setShowScanner(false)}
                />
            )}

            {state.isSaving && (
                <div className="fixed inset-0 z-50 grid place-items-center bg-white/80 animate-in fade-in duration-200">
                    <IliosLoader label="Αποθήκευση παραγγελίας…" />
                </div>
            )}
        </div>
    );
}
