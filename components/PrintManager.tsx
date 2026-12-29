import { getOrderCustomerName } from '../utils/orderCustomer';
import { labelPrinter } from '../features/printing/labelPrinter';
import LabelPrintCenter from './printing/LabelPrintCenter';
import React, { useEffect, useRef } from 'react';
import { Product, ProductVariant, Order, ProductionBatch, AggregatedData, Offer, SupplierOrder, GlobalSettings, AssemblyPrintData, StageBatchPrintData, AssemblyPrintRow, OrderShipment, OrderShipmentItem, LegalDocument, LegalDocumentLine, ProformaDocument, ProformaDocumentLine } from '../types';
import OrderInvoiceView from './OrderInvoiceView';
import ShipmentInvoiceView from './ShipmentInvoiceView';
import OfferPrintView from './OfferPrintView';
import SupplierOrderPrintView from './SupplierOrderPrintView';
import AggregatedProductionView from './AggregatedProductionView';
import PreparationView from './PreparationView';
import TechnicianView from './TechnicianView';
import AssemblyPrintView from './AssemblyPrintView';
import PriceListPrintView, { PriceListPrintData } from './PriceListPrintView';
import AnalyticsPrintReport from './AnalyticsPrintReport';
import SkuSalesPrintReport from './dashboard/SkuSalesPrintReport';
import OrderFinancialReport from './OrderFinancialReport';
import type { SkuSalesPrintData } from '../features/dashboard/skuSalesPrint';
import BarcodeView from './BarcodeView';
import PhotoCatalogPrintView from './PhotoCatalogPrintView';
import StageBatchPrintView from './StageBatchPrintView';
import LegalDocumentPrintView from './LegalDocumentPrintView';
import ProformaPrintView from './ProformaPrintView';
import { INITIAL_SETTINGS } from '../constants';
import { transliterateForBarcode } from '../utils/pricingEngine';
import { PrintLabelItem } from '../features/printing';
import {
    buildPrintIframeOnloadScript,
    isLabelPrintJob,
    PRINT_IFRAME_PAGE_MARGIN_CSS,
} from '../utils/printPageStyles';

interface PrintManagerProps {
    settings: GlobalSettings | undefined;
    products: Product[] | undefined;
    materials: any[] | undefined;
    molds: any[] | undefined;
    printItems: PrintLabelItem[];
    orderToPrint: Order | null;
    ordersToPrint: Order[] | null;
    remainingOrderToPrint: Order | null;
    shipmentToPrint: { order: Order; shipment: OrderShipment; shipmentItems: OrderShipmentItem[] } | null;
    shipmentsToPrint: Array<{ order: Order; shipment: OrderShipment; shipmentItems: OrderShipmentItem[] }> | null;
    offerToPrint: Offer | null;
    supplierOrderToPrint: SupplierOrder | null;
    aggregatedPrintData: AggregatedData | null;
    preparationPrintData: { batches: ProductionBatch[] } | null;
    technicianPrintData: { batches: ProductionBatch[] } | null;
    assemblyPrintData: AssemblyPrintData | null;
    priceListPrintData: PriceListPrintData | null;
    analyticsPrintData: any | null;
    skuSalesPrintData: SkuSalesPrintData | null;
    orderAnalyticsData: { stats: any, order: Order } | null;
    photoCatalogPrintData: Product[] | null;
    stageBatchPrintData: StageBatchPrintData | null;
    legalDocumentToPrint: { document: LegalDocument; lines: LegalDocumentLine[] } | null;
    proformaToPrint: { document: ProformaDocument; lines: ProformaDocumentLine[] } | null;
    setPrintItems: React.Dispatch<React.SetStateAction<PrintLabelItem[]>>;
    setOrderToPrint: (order: Order | null) => void;
    setOrdersToPrint: (orders: Order[] | null) => void;
    setRemainingOrderToPrint: (order: Order | null) => void;
    setShipmentToPrint: (shipment: { order: Order; shipment: OrderShipment; shipmentItems: OrderShipmentItem[] } | null) => void;
    setShipmentsToPrint: (shipments: Array<{ order: Order; shipment: OrderShipment; shipmentItems: OrderShipmentItem[] }> | null) => void;
    setOfferToPrint: (offer: Offer | null) => void;
    setSupplierOrderToPrint: (order: SupplierOrder | null) => void;
    setAggregatedPrintData: (data: AggregatedData | null) => void;
    setPreparationPrintData: (data: { batches: ProductionBatch[] } | null) => void;
    setTechnicianPrintData: (data: { batches: ProductionBatch[] } | null) => void;
    setAssemblyPrintData: (data: AssemblyPrintData | null) => void;
    setPriceListPrintData: (data: PriceListPrintData | null) => void;
    setAnalyticsPrintData: (data: any | null) => void;
    setSkuSalesPrintData: (data: SkuSalesPrintData | null) => void;
    setOrderAnalyticsData: (data: { stats: any, order: Order } | null) => void;
    setPhotoCatalogPrintData: (data: Product[] | null) => void;
    setStageBatchPrintData: (data: StageBatchPrintData | null) => void;
    setLegalDocumentToPrint: (data: { document: LegalDocument; lines: LegalDocumentLine[] } | null) => void;
    setProformaToPrint: (data: { document: ProformaDocument; lines: ProformaDocumentLine[] } | null) => void;
}

export const PrintManager: React.FC<PrintManagerProps> = ({
    settings, products, materials, molds,
    printItems, orderToPrint, ordersToPrint, remainingOrderToPrint, shipmentToPrint, shipmentsToPrint, offerToPrint, supplierOrderToPrint,
    aggregatedPrintData, preparationPrintData,
    technicianPrintData, assemblyPrintData, priceListPrintData, analyticsPrintData, skuSalesPrintData,
    orderAnalyticsData, photoCatalogPrintData, stageBatchPrintData, legalDocumentToPrint, proformaToPrint,
    setPrintItems, setOrderToPrint, setOrdersToPrint, setRemainingOrderToPrint, setShipmentToPrint, setShipmentsToPrint, setOfferToPrint, setSupplierOrderToPrint,
    setAggregatedPrintData, setPreparationPrintData,
    setTechnicianPrintData, setAssemblyPrintData, setPriceListPrintData, setAnalyticsPrintData, setSkuSalesPrintData,
    setOrderAnalyticsData, setPhotoCatalogPrintData, setStageBatchPrintData, setLegalDocumentToPrint, setProformaToPrint
}) => {
    const printContainerRef = useRef<HTMLDivElement>(null);
    const iframeRef = useRef<HTMLIFrameElement>(null);
    const sent = useRef(new WeakSet<PrintLabelItem[]>());
    /** Labels that no USB station takes. Only these are drawn here and reach the browser's print window. */
    const forBrowser = useRef(new WeakSet<PrintLabelItem[]>());
    const [browserQueue, setBrowserQueue] = React.useState<PrintLabelItem[][]>([]);
    const browserLabels = forBrowser.current.has(printItems) ? printItems : [];
    useEffect(() => {
        if (!printItems.length || !settings || !products || !materials || forBrowser.current.has(printItems)) return;
        if (!sent.current.has(printItems)) {
            sent.current.add(printItems);
            labelPrinter.start(printItems, settings, items => setBrowserQueue(queue => [...queue, [...items]]));
        }
        // Free at once, so the next print neither waits for this one nor is cleared by it.
        setPrintItems(current => current === printItems ? [] : current);
    }, [printItems, settings, products, materials, setPrintItems]);
    useEffect(() => {
        const next = browserQueue[0];
        if (!next || printItems.length) return;
        forBrowser.current.add(next);
        setPrintItems(next);
        setBrowserQueue(queue => queue.filter(items => items !== next));
    }, [browserQueue, printItems, setPrintItems]);
    const sanitizeFilename = (value: string) => value
        .replace(/[\s\W]+/g, '_')
        .replace(/_+/g, '_')
        .replace(/^_+|_+$/g, '');

    const getSafeClientName = (name?: string) => {
        if (!name) return '';
        return sanitizeFilename(transliterateForBarcode(name).trim());
    };

    const getSingleOrderFromBatches = (batches: ProductionBatch[]) => {
        const orderIds = [...new Set(batches.map(b => b.order_id).filter(Boolean))] as string[];
        if (orderIds.length !== 1) return null;
        const enriched = batches as Array<ProductionBatch & { customer_name?: string }>;
        const customerName = enriched.find(b => b.customer_name)?.customer_name;
        return { orderId: orderIds[0], customerName };
    };

    const getSingleOrderFromAssemblyRows = (rows: AssemblyPrintRow[]) => {
        const orderIds = [...new Set(rows.map(r => r.order_id).filter(Boolean))];
        if (orderIds.length !== 1) return null;
        const orderId = orderIds[0];
        const customerName = rows.find(r => r.order_id === orderId)?.customer_name;
        return { orderId, customerName };
    };

    useEffect(() => {
        const shouldPrint = browserLabels.length > 0 || orderToPrint || (ordersToPrint && ordersToPrint.length > 0) || remainingOrderToPrint || shipmentToPrint || (shipmentsToPrint && shipmentsToPrint.length > 0) || offerToPrint || aggregatedPrintData || preparationPrintData || technicianPrintData || assemblyPrintData || priceListPrintData || analyticsPrintData || skuSalesPrintData || orderAnalyticsData || supplierOrderToPrint || (photoCatalogPrintData && photoCatalogPrintData.length > 0) || stageBatchPrintData || legalDocumentToPrint || proformaToPrint;
        if (shouldPrint && settings && products && materials) {
            let paginationAttempts = 0;
            let timer: ReturnType<typeof setTimeout>;
            const preparePrint = () => {
                const printContent = printContainerRef.current;
                const iframe = iframeRef.current;
                if (!printContent || !iframe) return;
                const legalPagination = legalDocumentToPrint
                    ? printContent.querySelector<HTMLElement>('[data-legal-print-pagination-ready]')
                    : null;
                if (legalDocumentToPrint && legalPagination?.dataset.legalPrintPaginationReady !== 'true') {
                    paginationAttempts += 1;
                    if (paginationAttempts <= 100) {
                        timer = setTimeout(preparePrint, 50);
                        return;
                    }
                    console.error('Η σελιδοποίηση του παραστατικού δεν ολοκληρώθηκε πριν από την εκτύπωση.');
                    setLegalDocumentToPrint(null);
                    return;
                }

                const iframeDoc = iframe.contentWindow?.document;
                if (!iframeDoc) return;

                let docTitle = 'Ilios_Print_Job';
                const dateStr = new Date().toISOString().split('T')[0];
                const previousWindowTitle = document.title;
                let titleRestored = false;
                const restoreWindowTitle = () => {
                    if (!titleRestored) {
                        document.title = previousWindowTitle;
                        titleRestored = true;
                    }
                };

                if (legalDocumentToPrint) {
                    const legalNumber = legalDocumentToPrint.document.series && legalDocumentToPrint.document.aa
                        ? `${legalDocumentToPrint.document.series}_${legalDocumentToPrint.document.aa}`
                        : legalDocumentToPrint.document.id.slice(0, 8);
                    docTitle = `Legal_${legalNumber}_${dateStr}`;
                } else if (proformaToPrint) {
                    const proformaNumber = proformaToPrint.document.series && proformaToPrint.document.aa
                        ? `${proformaToPrint.document.series}_${proformaToPrint.document.aa}`
                        : proformaToPrint.document.id.slice(0, 8);
                    docTitle = `Proforma_${proformaNumber}_${dateStr}`;
                } else if (photoCatalogPrintData && photoCatalogPrintData.length > 0) {
                    const dateStr = new Date().toISOString().split('T')[0];
                    docTitle = `Photo_Catalog_${dateStr}_${photoCatalogPrintData.length}items`;
                } else if (priceListPrintData) {
                    docTitle = priceListPrintData.title;
                } else if (orderAnalyticsData) {
                    const safeName = getSafeClientName(getOrderCustomerName(orderAnalyticsData.order));
                    docTitle = `Analytics_${safeName || 'Order'}_${orderAnalyticsData.order.id}`;
                } else if (analyticsPrintData) {
                    docTitle = `Economics_${dateStr}`;
                } else if (skuSalesPrintData) {
                    docTitle = skuSalesPrintData.title;
                } else if (remainingOrderToPrint) {
                    const safeName = getSafeClientName(getOrderCustomerName(remainingOrderToPrint));
                    docTitle = `Remaining_Items_${safeName || 'Client'}_${remainingOrderToPrint.id}`;
                } else if (shipmentsToPrint && shipmentsToPrint.length > 0) {
                    docTitle = 'ΜΕΡΙΚΗ ΠΡΟΣΦΟΡΑ';
                } else if (shipmentToPrint) {
                    docTitle = 'ΜΕΡΙΚΗ ΠΡΟΣΦΟΡΑ';
                } else if (ordersToPrint && ordersToPrint.length > 0) {
                    docTitle = 'ΠΡΟΣΦΟΡΑ ILIOS';
                } else if (orderToPrint) {
                    docTitle = 'ΠΡΟΣΦΟΡΑ ILIOS';
                } else if (offerToPrint) {
                    const safeName = getSafeClientName(getOrderCustomerName(offerToPrint));
                    docTitle = `Offer_${safeName || 'Client'}_${offerToPrint.id}`;
                } else if (supplierOrderToPrint) {
                    docTitle = `PO_${supplierOrderToPrint.supplier_name.replace(/[\s\W]+/g, '_')}_${supplierOrderToPrint.id.slice(0, 6)}`;
                } else if (aggregatedPrintData) {
                    if (aggregatedPrintData.orderId) {
                        const safeName = getSafeClientName(aggregatedPrintData.customerName);
                        docTitle = `Production_${safeName || 'Order'}_${aggregatedPrintData.orderId}`;
                    } else {
                        docTitle = `Production_Summary_${dateStr}`;
                    }
                } else if (preparationPrintData) {
                    const singleOrder = getSingleOrderFromBatches(preparationPrintData.batches);
                    if (singleOrder) {
                        const safeName = getSafeClientName(singleOrder.customerName);
                        docTitle = `Preparation_${safeName || 'Order'}_${singleOrder.orderId}`;
                    } else {
                        docTitle = `Preparation_Sheet_${dateStr}`;
                    }
                } else if (technicianPrintData) {
                    const singleOrder = getSingleOrderFromBatches(technicianPrintData.batches);
                    if (singleOrder) {
                        const safeName = getSafeClientName(singleOrder.customerName);
                        docTitle = `Technician_${safeName || 'Order'}_${singleOrder.orderId}`;
                    } else {
                        docTitle = `Technician_Sheet_${dateStr}`;
                    }
                } else if (assemblyPrintData) {
                    const singleOrder = getSingleOrderFromAssemblyRows(assemblyPrintData.rows);
                    if (singleOrder) {
                        const safeName = getSafeClientName(singleOrder.customerName);
                        docTitle = `Synarmologisi_${safeName || 'Paraggelia'}_${singleOrder.orderId}`;
                    } else {
                        docTitle = `Synarmologisi_Fyllo_${dateStr}`;
                    }
                } else if (printItems.length > 0) {
                    const format = printItems[0].format || 'standard';
                    const totalQty = printItems.reduce((acc, item) => acc + item.quantity, 0);

                    if (printItems.length === 1) {
                        const item = printItems[0];
                        const sku = item.variant ? item.product.sku + item.variant.suffix : item.product.sku;
                        docTitle = `Label_${sku}_${format}`;
                    } else {
                        const firstSku = printItems[0].product.sku;
                        const allSameProduct = printItems.every(i => i.product.sku === firstSku);
                        if (allSameProduct) {
                            docTitle = `Labels_${firstSku}_Variants_${format}_${totalQty}qty`;
                        } else {
                            docTitle = `Labels_Batch_${format}_${totalQty}qty_${dateStr}`;
                        }
                    }
                } else if (stageBatchPrintData) {
                    const safeName = getSafeClientName(stageBatchPrintData.customerName);
                    docTitle = `Stage_${stageBatchPrintData.stageId}_${safeName || 'Order'}_${dateStr}`;
                }

                const exactPdfTitles = new Set(['ΜΕΡΙΚΗ ΠΡΟΣΦΟΡΑ', 'ΠΡΟΣΦΟΡΑ ILIOS']);
                if (skuSalesPrintData?.title) exactPdfTitles.add(skuSalesPrintData.title);
                docTitle = exactPdfTitles.has(docTitle) ? docTitle : (sanitizeFilename(docTitle) || 'Ilios_Print_Job');
                document.title = docTitle;

                let cleaned = false;
                const cleanup = () => {
                    // The 30 second fallback must not clear a later print.
                    if (cleaned) return;
                    cleaned = true;
                    setPrintItems([]); setOrderToPrint(null); setOrdersToPrint(null); setRemainingOrderToPrint(null); setShipmentToPrint(null); setOfferToPrint(null);
                    setAggregatedPrintData(null); setPreparationPrintData(null);
                    setTechnicianPrintData(null); setAssemblyPrintData(null); setPriceListPrintData(null);
                    setAnalyticsPrintData(null); setSkuSalesPrintData(null); setOrderAnalyticsData(null);
                    setSupplierOrderToPrint(null); setPhotoCatalogPrintData(null);
                    setStageBatchPrintData(null);
                    setShipmentsToPrint(null);
                    setLegalDocumentToPrint(null);
                    setProformaToPrint(null);
                    restoreWindowTitle();
                };

                iframeDoc.open();

                const printingLabels = isLabelPrintJob(printItems);

                let styles = '';
                document.querySelectorAll('style, link[rel="stylesheet"]').forEach(el => {
                    styles += el.outerHTML;
                });

                iframeDoc.write(`
                  <html>
                    <head>
                      <title>${docTitle}</title>
                      ${styles}
                      <style>
                        body { background: white !important; margin: 0; padding: 0; }
                        .print-view { display: block !important; }
                        .print-area { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: flex-start; }
                        .label-container { 
                            page-break-after: always !important; 
                            break-after: page !important;
                            margin: 0 !important;
                            display: flex !important;
                        }
                        @media print {
                          @page {
                            ${printingLabels
                                ? 'size: auto; margin: 0 !important;'
                                : legalDocumentToPrint
                                    ? 'size: A4; margin: 0 !important;'
                                    : 'size: auto; margin-left: 0; margin-right: 0; margin-bottom: 0;'}
                          }
                          html, body { height: 100%; margin: 0 !important; padding: 0 !important; }
                          .label-container { display: flex !important; }
                        }
                        * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
                        .legal-print-header {
                          display: block !important;
                          visibility: visible !important;
                          opacity: 1 !important;
                        }
                      </style>
                    </head>
                    <body>
                      <div class="print-view">
                        ${printContent.innerHTML}
                      </div>
                      <script>
                        ${buildPrintIframeOnloadScript(
                            printingLabels || legalDocumentToPrint ? undefined : PRINT_IFRAME_PAGE_MARGIN_CSS,
                        )}
                      </script>
                    </body>
                  </html>
                `);
                iframeDoc.close();

                const handleAfterPrint = () => {
                    cleanup();
                    window.removeEventListener('focus', handleAfterPrint);
                };
                window.addEventListener('focus', handleAfterPrint, { once: true });
                setTimeout(cleanup, 30000);

            };
            timer = setTimeout(preparePrint, 800);

            return () => clearTimeout(timer);
        }
}, [printItems, orderToPrint, ordersToPrint, remainingOrderToPrint, shipmentToPrint, shipmentsToPrint, aggregatedPrintData, preparationPrintData, technicianPrintData, assemblyPrintData, priceListPrintData, analyticsPrintData, skuSalesPrintData, offerToPrint, orderAnalyticsData, supplierOrderToPrint, photoCatalogPrintData, stageBatchPrintData, legalDocumentToPrint, proformaToPrint, settings, products, materials]);

    if (!settings || !products || !materials || !molds) return null;

    return (
        <>
            <div
                ref={printContainerRef}
                className="print-view"
                aria-hidden="true"
                style={{
                    display: 'block',
                    position: 'fixed',
                    left: '-100000px',
                    top: 0,
                    width: '210mm',
                    visibility: 'hidden',
                    pointerEvents: 'none',
                }}
            >
                {orderToPrint && <OrderInvoiceView order={orderToPrint} revisionSuffix={(orderToPrint as any)._revisionSuffix} />}
                {ordersToPrint && ordersToPrint.map((order) => (
                    <OrderInvoiceView key={order.id} order={order} />
                ))}
                {remainingOrderToPrint && <OrderInvoiceView order={remainingOrderToPrint} title="ΥΠΟΛΟΙΠΑ ΕΙΔΗ ΠΡΟΣΦΟΡΑΣ" />}
                {shipmentsToPrint && shipmentsToPrint.length > 0 && (
                    <>
                    {shipmentsToPrint.map((payload) => (
                        <ShipmentInvoiceView
                            key={payload.shipment.id}
                            order={payload.order}
                            shipment={payload.shipment}
                            shipmentItems={payload.shipmentItems}
                            products={products}
                        />
                    ))}
                    </>
                )}
                {shipmentToPrint && <ShipmentInvoiceView order={shipmentToPrint.order} shipment={shipmentToPrint.shipment} shipmentItems={shipmentToPrint.shipmentItems} products={products} />}
                {offerToPrint && <OfferPrintView offer={offerToPrint} />}
                {supplierOrderToPrint && <SupplierOrderPrintView order={supplierOrderToPrint} products={products} />}
                {aggregatedPrintData && <AggregatedProductionView data={aggregatedPrintData} settings={settings} />}
                {preparationPrintData && <PreparationView batches={preparationPrintData.batches} allMaterials={materials} allProducts={products} allMolds={molds} />}
                {technicianPrintData && <TechnicianView batches={technicianPrintData.batches} />}
                {assemblyPrintData && <AssemblyPrintView rows={assemblyPrintData.rows} allProducts={products} allMaterials={materials} allMolds={molds} />}
                {priceListPrintData && <PriceListPrintView data={priceListPrintData} />}
                {analyticsPrintData && <AnalyticsPrintReport stats={analyticsPrintData} title={analyticsPrintData.title} />}
                {skuSalesPrintData && <SkuSalesPrintReport data={skuSalesPrintData} />}
                {orderAnalyticsData && (
                    <OrderFinancialReport
                        stats={orderAnalyticsData.stats}
                        orderId={orderAnalyticsData.order.id}
                        customerName={getOrderCustomerName(orderAnalyticsData.order)}
                        date={new Date().toLocaleDateString('el-GR')}
                        silverPrice={orderAnalyticsData.order.custom_silver_rate || settings.silver_price_gram}
                    />
                )}
                {browserLabels.length > 0 && (
                    <div className="print-area">
                        {browserLabels.flatMap(item => Array.from({ length: item.quantity }, () => ({ product: item.product, variant: item.variant, size: item.size, format: item.format || 'standard', showPrice: item.showPrice, priceTier: item.priceTier, codifiedPrice: item.codifiedPrice, labelOverrides: item.labelOverrides }))).map((item, idx) => (
                            <BarcodeView
                                settings={settings}
                                key={`${idx}`}
                                product={item.product}
                                variant={item.variant}
                                width={item.format === 'retail' ? (settings.retail_barcode_width_mm || INITIAL_SETTINGS.retail_barcode_width_mm) : settings.barcode_width_mm}
                                height={item.format === 'retail' ? (settings.retail_barcode_height_mm || INITIAL_SETTINGS.retail_barcode_height_mm) : settings.barcode_height_mm}
                                format={item.format}
                                size={item.size}
                                showPrice={item.showPrice}
                                priceTier={item.priceTier}
                                codifiedPrice={item.codifiedPrice}
                                labelOverrides={item.labelOverrides}
                            />
                        ))}
                    </div>
                )}
                {photoCatalogPrintData && photoCatalogPrintData.length > 0 && (
                    <PhotoCatalogPrintView
                        products={photoCatalogPrintData}
                        molds={molds}
                        date={new Date().toLocaleDateString('el-GR')}
                    />
                )}
                {stageBatchPrintData && products && (
                    <StageBatchPrintView data={stageBatchPrintData} allProducts={products} />
                )}
                {legalDocumentToPrint && (
                  <LegalDocumentPrintView
                      document={legalDocumentToPrint.document}
                      lines={legalDocumentToPrint.lines}
                  />
                )}
                {proformaToPrint && (
                  <ProformaPrintView
                      document={proformaToPrint.document}
                      lines={proformaToPrint.lines}
                  />
                )}
            </div>
            <LabelPrintCenter />
            <iframe
                ref={iframeRef}
                id="print-iframe"
                style={{ position: 'absolute', width: 0, height: 0, border: 'none', visibility: 'hidden' }}
                title="Print Bridge"
            ></iframe>
        </>
    );
};
