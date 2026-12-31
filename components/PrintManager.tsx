import { getOrderCustomerName } from '../utils/orderCustomer';
import { labelPrinter } from '../features/printing/labelPrinter';
import LabelPrintCenter from './printing/LabelPrintCenter';
import { useUI } from './UIProvider';
import { useRestartBlocker } from '../hooks/useRestartBlocker';
import { printRequest, usePrintRuns } from '../hooks/usePrintRuns';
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

const NO_LABELS: PrintLabelItem[] = [];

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
    const printRuns = usePrintRuns();
    const sent = useRef(new WeakSet<PrintLabelItem[]>());
    /** Labels that no USB station takes. Only these are drawn here and reach the browser's print window. */
    const [browserQueue, setBrowserQueue] = React.useState<PrintLabelItem[][]>([]);
    const head = browserQueue[0];
    const inFrame = useRef<{ abandon: () => void; dispose: () => void } | null>(null);
    const frameSerial = useRef(0);
    const { showToast } = useUI();
    useRestartBlocker({ label: 'Εκτύπωση σε εξέλιξη', busy: !!head });
    const frameMounted = !!(settings && products && materials && molds);
    useEffect(() => {
        if (!frameMounted) inFrame.current?.abandon();
    }, [frameMounted]);
    useEffect(() => () => inFrame.current?.dispose(), []);
    useEffect(() => {
        if (!printItems.length || !settings || !products || !materials) return;
        if (!sent.current.has(printItems)) {
            sent.current.add(printItems);
            labelPrinter.start(printItems, settings, items => setBrowserQueue(queue => [...queue, [...items]]));
        }
        // Free at once, so the next print neither waits for this one nor is cleared by it.
        setPrintItems(current => current === printItems ? [] : current);
    }, [printItems, settings, products, materials, setPrintItems]);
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

    const documents = [
        ...printRequest(orderToPrint, setOrderToPrint),
        ...printRequest(ordersToPrint, setOrdersToPrint),
        ...printRequest(remainingOrderToPrint, setRemainingOrderToPrint),
        ...printRequest(shipmentToPrint, setShipmentToPrint),
        ...printRequest(shipmentsToPrint, setShipmentsToPrint),
        ...printRequest(offerToPrint, setOfferToPrint),
        ...printRequest(supplierOrderToPrint, setSupplierOrderToPrint),
        ...printRequest(aggregatedPrintData, setAggregatedPrintData),
        ...printRequest(preparationPrintData, setPreparationPrintData),
        ...printRequest(technicianPrintData, setTechnicianPrintData),
        ...printRequest(assemblyPrintData, setAssemblyPrintData),
        ...printRequest(priceListPrintData, setPriceListPrintData),
        ...printRequest(analyticsPrintData, setAnalyticsPrintData),
        ...printRequest(skuSalesPrintData, setSkuSalesPrintData),
        ...printRequest(orderAnalyticsData, setOrderAnalyticsData),
        ...printRequest(photoCatalogPrintData, setPhotoCatalogPrintData),
        ...printRequest(stageBatchPrintData, setStageBatchPrintData),
        ...printRequest(legalDocumentToPrint, setLegalDocumentToPrint),
        ...printRequest(proformaToPrint, setProformaToPrint),
    ];
    // A4 documents and labels require different page sizes. Keep any waiting labels in the FIFO.
    const browserLabels = documents.length ? NO_LABELS : head ?? NO_LABELS;
    useEffect(() => {
        // The iframe waits for resources and then for window.print(). Never overwrite it mid-handoff.
        if (inFrame.current) return;
        const requests = browserLabels.length
            ? [{ value: browserLabels, release: () => {} }] // dequeued by the frame, never by a stale focus/timeout
            : documents;
        if (frameMounted && printRuns.ready(requests)) {
            let paginationAttempts = 0;
            let timer: ReturnType<typeof setTimeout>;
            const preparePrint = () => {
                const printContent = printContainerRef.current;
                const iframe = iframeRef.current;
                if (!printContent || !iframe) return;
                // Treat a browser request as one batch: never print a warning as a label,
                // or silently print a subset that would be duplicated on a corrected retry.
                const retailCount = browserLabels.reduce((n, item) => n + (item.format === 'retail' ? item.quantity : 0), 0);
                const rejectRetail = (sku?: string) => {
                    showToast(`Δεν στάλθηκε καμία ετικέτα αυτής της εκτύπωσης. Ελέγξτε την ετικέτα λιανικής${sku ? ` (${sku})` : ''} και δοκιμάστε ξανά.`, 'warning');
                    setBrowserQueue(queue => queue[0] === browserLabels ? queue.slice(1) : queue);
                };
                if (retailCount) {
                    const invalid = printContent.querySelector<HTMLElement>('span[data-retail-print-sku]');
                    if (invalid || printContent.querySelectorAll('img[data-retail-print-sku]').length !== retailCount) {
                        rejectRetail(invalid?.dataset.retailPrintSku);
                        return;
                    }
                }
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
                    requests.find(({ value }) => value === legalDocumentToPrint)?.release();
                    return;
                }

                const iframeDoc = iframe.contentWindow?.document;
                if (!iframeDoc) return;

                let docTitle = 'Ilios_Print_Job';
                const dateStr = new Date().toISOString().split('T')[0];
                const previousWindowTitle = document.title;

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
                } else if (browserLabels.length > 0) {
                    const format = browserLabels[0].format || 'standard';
                    const totalQty = browserLabels.reduce((acc, item) => acc + item.quantity, 0);

                    if (browserLabels.length === 1) {
                        const item = browserLabels[0];
                        const sku = item.variant ? item.product.sku + item.variant.suffix : item.product.sku;
                        docTitle = `Label_${sku}_${format}`;
                    } else {
                        const firstSku = browserLabels[0].product.sku;
                        const allSameProduct = browserLabels.every(i => i.product.sku === firstSku);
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

                const printingLabels = isLabelPrintJob(browserLabels);
                // One event per handoff: a late load from an abandoned frame cannot print or release another job.
                const readyEvent = printingLabels ? `ilios-label-ready-${++frameSerial.current}` : undefined;
                if (readyEvent) {
                    const dispose = () => {
                        clearTimeout(loadDeadline);
                        iframe.removeEventListener(readyEvent, print);
                        inFrame.current = null;
                    };
                    const finish = (uncertain: boolean) => {
                        dispose();
                        if (uncertain) showToast(`Δεν επιβεβαιώθηκε η εκτύπωση για ${browserLabels[0].product.sku}. Έλεγξε τον εκτυπωτή πριν ξαναστείλεις τις ετικέτες.`, 'warning');
                        setBrowserQueue(queue => queue[0] === browserLabels ? queue.slice(1) : queue);
                    };
                    const print = () => {
                        clearTimeout(loadDeadline); // time spent in the user's print dialog is not a load failure
                        try {
                            const win = iframe.contentWindow;
                            if (!win) { finish(true); return; }
                            if (retailCount) {
                                // onload can fire even when an image failed to decode in the iframe.
                                const images = win.document.querySelectorAll<HTMLImageElement>('img[data-retail-print-sku]');
                                const broken = Array.from(images).find(img => !img.complete || !img.naturalWidth);
                                if (images.length !== retailCount || broken) {
                                    dispose();
                                    document.title = previousWindowTitle;
                                    rejectRetail(broken?.dataset.retailPrintSku);
                                    return;
                                }
                            }
                            win.focus();
                            win.print();
                        } catch { finish(true); return; }
                        finish(false);
                    };
                    const loadDeadline = setTimeout(() => finish(true), 60_000);
                    inFrame.current = { abandon: () => finish(true), dispose };
                    iframe.addEventListener(readyEvent, print, { once: true });
                }

                iframeDoc.open();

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
                        ${readyEvent
                            ? `window.onload = function() {
                                setTimeout(function() {
                                    window.frameElement?.dispatchEvent(new Event(${JSON.stringify(readyEvent)}));
                                }, 500);
                            };`
                            : buildPrintIframeOnloadScript(
                                legalDocumentToPrint ? undefined : PRINT_IFRAME_PAGE_MARGIN_CSS,
                            )}
                      </script>
                    </body>
                  </html>
                `);
                iframeDoc.close();

                printRuns.begin(requests, () => { document.title = previousWindowTitle; });
            };
            timer = setTimeout(preparePrint, 800);

            return () => clearTimeout(timer);
        }
    }, [head, frameMounted, orderToPrint, ordersToPrint, remainingOrderToPrint, shipmentToPrint, shipmentsToPrint, aggregatedPrintData, preparationPrintData, technicianPrintData, assemblyPrintData, priceListPrintData, analyticsPrintData, skuSalesPrintData, offerToPrint, orderAnalyticsData, supplierOrderToPrint, photoCatalogPrintData, stageBatchPrintData, legalDocumentToPrint, proformaToPrint, settings, products, materials]);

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
