import React, { useEffect, useRef } from 'react';
import { printRequest, usePrintRuns } from '../hooks/usePrintRuns';
import { usePrint } from './PrintContext';
import LegalDocumentPrintView from './LegalDocumentPrintView';
import ProformaPrintView from './ProformaPrintView';
import {
  buildPrintIframeOnloadScript,
  PRINT_IFRAME_PAGE_MARGIN_CSS,
} from '../utils/printPageStyles';

const sanitizeFilename = (name: string) => name.replace(/[<>:"/\\|?*]+/g, '_').replace(/\s+/g, '_');

const LegalOnlyPrintManager: React.FC = () => {
  const {
    legalDocumentToPrint,
    proformaToPrint,
    setLegalDocumentToPrint,
    setProformaToPrint,
  } = usePrint();
  const printContainerRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const printRuns = usePrintRuns();

  useEffect(() => {
    const requests = [
      ...printRequest(legalDocumentToPrint, setLegalDocumentToPrint),
      ...printRequest(proformaToPrint, setProformaToPrint),
    ];
    if (!printRuns.ready(requests)) return;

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
        requests.find(({ value }) => value === legalDocumentToPrint)?.release();
        return;
      }

      const iframeDoc = iframe.contentWindow?.document;
      if (!iframeDoc) return;

      const dateStr = new Date().toISOString().split('T')[0];
      let docTitle = 'Parastatiko_Print';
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
      }

      const previousWindowTitle = document.title;
      document.title = sanitizeFilename(docTitle);

      iframeDoc.open();

      let styles = '';
      document.querySelectorAll('style, link[rel="stylesheet"]').forEach((el) => {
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
              @media print {
                @page { ${legalDocumentToPrint ? 'size: A4; margin: 0 !important;' : 'size: auto; margin-left: 0; margin-right: 0; margin-bottom: 0;'} }
                html, body { height: 100%; margin: 0 !important; padding: 0 !important; }
              }
              * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
            </style>
          </head>
          <body>
            <div class="print-view">
              ${printContent.innerHTML}
            </div>
            <script>
              ${buildPrintIframeOnloadScript(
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
  }, [legalDocumentToPrint, proformaToPrint, setLegalDocumentToPrint, setProformaToPrint, printRuns]);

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
      <iframe
        ref={iframeRef}
        id="print-iframe"
        style={{ position: 'absolute', width: 0, height: 0, border: 'none', visibility: 'hidden' }}
        title="Print Bridge"
      />
    </>
  );
};

export default LegalOnlyPrintManager;
