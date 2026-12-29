import { useRestartBlocker } from '../hooks/useRestartBlocker';
import React, { createContext, useContext, useState } from 'react';
import { Order, ProductionBatch, AggregatedData, Offer, SupplierOrder, AssemblyPrintData, StageBatchPrintData, OrderShipment, OrderShipmentItem, LegalDocument, LegalDocumentLine, ProformaDocument, ProformaDocumentLine } from '../types';
import { PriceListPrintData } from './PriceListPrintView';
import { PrintLabelItem } from '../features/printing';
import type { SkuSalesPrintData } from '../features/dashboard/skuSalesPrint';

interface PrintContextType {
    printItems: PrintLabelItem[];
    setPrintItems: React.Dispatch<React.SetStateAction<PrintLabelItem[]>>;
    orderToPrint: Order | null;
    setOrderToPrint: (order: Order | null) => void;
    ordersToPrint: Order[] | null;
    setOrdersToPrint: (orders: Order[] | null) => void;
    remainingOrderToPrint: Order | null;
    setRemainingOrderToPrint: (order: Order | null) => void;
    shipmentToPrint: { order: Order; shipment: OrderShipment; shipmentItems: OrderShipmentItem[] } | null;
    setShipmentToPrint: (shipment: { order: Order; shipment: OrderShipment; shipmentItems: OrderShipmentItem[] } | null) => void;
    shipmentsToPrint: Array<{ order: Order; shipment: OrderShipment; shipmentItems: OrderShipmentItem[] }> | null;
    setShipmentsToPrint: (shipments: Array<{ order: Order; shipment: OrderShipment; shipmentItems: OrderShipmentItem[] }> | null) => void;
    offerToPrint: Offer | null;
    setOfferToPrint: (offer: Offer | null) => void;
    supplierOrderToPrint: SupplierOrder | null;
    setSupplierOrderToPrint: (order: SupplierOrder | null) => void;
    aggregatedPrintData: AggregatedData | null;
    setAggregatedPrintData: (data: AggregatedData | null) => void;
    preparationPrintData: { batches: ProductionBatch[] } | null;
    setPreparationPrintData: (data: { batches: ProductionBatch[] } | null) => void;
    technicianPrintData: { batches: ProductionBatch[] } | null;
    setTechnicianPrintData: (data: { batches: ProductionBatch[] } | null) => void;
    assemblyPrintData: AssemblyPrintData | null;
    setAssemblyPrintData: (data: AssemblyPrintData | null) => void;
    priceListPrintData: PriceListPrintData | null;
    setPriceListPrintData: (data: PriceListPrintData | null) => void;
    analyticsPrintData: any | null;
    setAnalyticsPrintData: (data: any | null) => void;
    skuSalesPrintData: SkuSalesPrintData | null;
    setSkuSalesPrintData: (data: SkuSalesPrintData | null) => void;
    orderAnalyticsData: { stats: any; order: Order } | null;
    setOrderAnalyticsData: (data: { stats: any; order: Order } | null) => void;
    stageBatchPrintData: StageBatchPrintData | null;
    setStageBatchPrintData: (data: StageBatchPrintData | null) => void;
    legalDocumentToPrint: { document: LegalDocument; lines: LegalDocumentLine[] } | null;
    setLegalDocumentToPrint: (data: { document: LegalDocument; lines: LegalDocumentLine[] } | null) => void;
    proformaToPrint: { document: ProformaDocument; lines: ProformaDocumentLine[] } | null;
    setProformaToPrint: (data: { document: ProformaDocument; lines: ProformaDocumentLine[] } | null) => void;
}

const PrintContext = createContext<PrintContextType | undefined>(undefined);

export const usePrint = () => {
    const context = useContext(PrintContext);
    if (!context) {
        throw new Error('usePrint must be used within a PrintProvider');
    }
    return context;
};

export const PrintProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [printItems, setPrintItems] = useState<PrintLabelItem[]>([]);
    const [orderToPrint, setOrderToPrint] = useState<Order | null>(null);
    const [ordersToPrint, setOrdersToPrint] = useState<Order[] | null>(null);
    const [remainingOrderToPrint, setRemainingOrderToPrint] = useState<Order | null>(null);
    const [shipmentToPrint, setShipmentToPrint] = useState<{ order: Order; shipment: OrderShipment; shipmentItems: OrderShipmentItem[] } | null>(null);
    const [shipmentsToPrint, setShipmentsToPrint] = useState<Array<{ order: Order; shipment: OrderShipment; shipmentItems: OrderShipmentItem[] }> | null>(null);
    const [offerToPrint, setOfferToPrint] = useState<Offer | null>(null);
    const [supplierOrderToPrint, setSupplierOrderToPrint] = useState<SupplierOrder | null>(null);
    const [aggregatedPrintData, setAggregatedPrintData] = useState<AggregatedData | null>(null);
    const [preparationPrintData, setPreparationPrintData] = useState<{ batches: ProductionBatch[] } | null>(null);
    const [technicianPrintData, setTechnicianPrintData] = useState<{ batches: ProductionBatch[] } | null>(null);
    const [assemblyPrintData, setAssemblyPrintData] = useState<AssemblyPrintData | null>(null);
    const [priceListPrintData, setPriceListPrintData] = useState<PriceListPrintData | null>(null);
    const [analyticsPrintData, setAnalyticsPrintData] = useState<any | null>(null);
    const [skuSalesPrintData, setSkuSalesPrintData] = useState<SkuSalesPrintData | null>(null);
    const [orderAnalyticsData, setOrderAnalyticsData] = useState<{ stats: any; order: Order } | null>(null);
    const [stageBatchPrintData, setStageBatchPrintData] = useState<StageBatchPrintData | null>(null);
    const [legalDocumentToPrint, setLegalDocumentToPrint] = useState<{ document: LegalDocument; lines: LegalDocumentLine[] } | null>(null);
    const [proformaToPrint, setProformaToPrint] = useState<{ document: ProformaDocument; lines: ProformaDocumentLine[] } | null>(null);
    useRestartBlocker({ label: 'Εκτύπωση σε εξέλιξη', busy: !!(printItems.length || orderToPrint || ordersToPrint || remainingOrderToPrint || shipmentToPrint || shipmentsToPrint || offerToPrint || supplierOrderToPrint || aggregatedPrintData || preparationPrintData || technicianPrintData || assemblyPrintData || priceListPrintData || analyticsPrintData || skuSalesPrintData || orderAnalyticsData || stageBatchPrintData || legalDocumentToPrint || proformaToPrint) });


    return (
        <PrintContext.Provider
            value={{
                printItems, setPrintItems,
                orderToPrint, setOrderToPrint,
                ordersToPrint, setOrdersToPrint,
                remainingOrderToPrint, setRemainingOrderToPrint,
                shipmentToPrint, setShipmentToPrint,
                shipmentsToPrint, setShipmentsToPrint,
                offerToPrint, setOfferToPrint,
                supplierOrderToPrint, setSupplierOrderToPrint,
                aggregatedPrintData, setAggregatedPrintData,
                preparationPrintData, setPreparationPrintData,
                technicianPrintData, setTechnicianPrintData,
                assemblyPrintData, setAssemblyPrintData,
                priceListPrintData, setPriceListPrintData,
                analyticsPrintData, setAnalyticsPrintData,
                skuSalesPrintData, setSkuSalesPrintData,
                orderAnalyticsData, setOrderAnalyticsData,
                stageBatchPrintData, setStageBatchPrintData,
                legalDocumentToPrint, setLegalDocumentToPrint,
                proformaToPrint, setProformaToPrint,
            }}
        >
            {children}
        </PrintContext.Provider>
    );
};
