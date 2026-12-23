import { useMemo, useState } from 'react';
import { ChevronRight, ScanLine, Truck, Van } from 'lucide-react';
import type { LegalDocument } from '../../types';
import { getLegalDocumentDisplayNumber, getLegalDocumentKindLabel, resolveLegalCarrierLabel, resolveSbzDispatchMethod, SBZ_OWN_MEANS_DISPATCH_METHOD } from '../../utils/legalDocuments';
import { formatCount } from '../../utils/numberFormat';
import BarcodeScanner from '../BarcodeScanner';
import EmptyState from '../ui/EmptyState';
import { Button, SegmentedControl, StatusPill, type Tone } from '../ui/kit';
import DeliveryStatusModal from './DeliveryStatusModal';

type Means = 'all' | 'own' | 'carrier';

const statusPill: Record<LegalDocument['status'], { label: string; tone: Tone }> = {
  draft: { label: 'Πρόχειρο', tone: 'neutral' },
  submitted: { label: 'Ελέγχεται η έκδοση', tone: 'warning' },
  issued: { label: 'Εκδόθηκε', tone: 'success' },
  failed: { label: 'Χρειάζεται διόρθωση', tone: 'danger' },
  cancelled: { label: 'Ακυρώθηκε', tone: 'neutral' },
};

const isOwn = (document: LegalDocument) => resolveSbzDispatchMethod(document.delivery) === SBZ_OWN_MEANS_DISPATCH_METHOD;
const dayOf = (document: LegalDocument) => String(document.delivery?.dispatch_date || document.issue_date || '').slice(0, 10);
const monthLabel = (month: string) => (/^\d{4}-\d{2}$/.test(month)
  ? new Date(`${month}-01T12:00:00`).toLocaleDateString('el-GR', { month: 'long', year: 'numeric' })
  : 'Χωρίς ημερομηνία');

/** Τι έφυγε, πότε, για πού και με ποιον. Κάθε γραμμή ανοίγει την κατάστασή της στη myDATA. */
export default function DeliveryLedger({ documents }: { documents: LegalDocument[] }) {
  const [means, setMeans] = useState<Means>('all');
  const [open, setOpen] = useState<LegalDocument | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scannedQr, setScannedQr] = useState<string | null>(null);

  const own = documents.filter(isOwn).length;
  const months = useMemo(() => {
    const groups = new Map<string, LegalDocument[]>();
    documents
      .filter((document) => means === 'all' || isOwn(document) === (means === 'own'))
      .sort((a, b) => `${dayOf(b)}${b.delivery?.dispatch_time || ''}`.localeCompare(`${dayOf(a)}${a.delivery?.dispatch_time || ''}`))
      .forEach((document) => {
        const month = dayOf(document).slice(0, 7);
        groups.set(month, [...(groups.get(month) || []), document]);
      });
    return [...groups];
  }, [documents, means]);

  const handleScan = (raw: string) => {
    const text = raw.trim();
    setScanning(false);
    const match = documents.find((document) => [document.provider_mydata_url, document.qr_url].some((url) => url && url.trim() === text));
    if (match) setOpen(match);
    else setScannedQr(text);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl<Means>
          label="Τρόπος αποστολής"
          value={means}
          onChange={setMeans}
          options={[
            { value: 'all', label: 'Όλες', count: documents.length },
            { value: 'carrier', label: 'Με μεταφορική', count: documents.length - own },
            { value: 'own', label: 'Ίδια μέσα', count: own },
          ]}
        />
        <Button icon={ScanLine} onClick={() => setScanning(true)} title="Δικό σας δελτίο για έναρξη ή παράδοση, δελτίο προμηθευτή για παραλαβή">Σάρωση QR</Button>
      </div>

      {months.length === 0 ? (
        <EmptyState
          icon={Truck}
          title={documents.length ? 'Καμία αποστολή με αυτόν τον τρόπο.' : 'Δεν υπάρχουν αποστολές.'}
          hint={documents.length ? undefined : 'Εμφανίζονται εδώ όσα παραστατικά εκδίδονται με δελτίο αποστολής.'}
        />
      ) : months.map(([month, rows]) => (
        <section key={month} aria-label={monthLabel(month)}>
          <h2 className="mb-2 flex items-baseline gap-2 px-1 text-sm font-semibold text-slate-900">
            {monthLabel(month)} <span className="font-normal text-slate-500">{formatCount(rows.length, 'αποστολή', 'αποστολές')}</span>
          </h2>
          <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white">
            {rows.map((document) => <DispatchRow key={document.id} document={document} onOpen={() => setOpen(document)} />)}
          </ul>
        </section>
      ))}

      {open && <DeliveryStatusModal document={open} onClose={() => setOpen(null)} />}
      {scannedQr && <DeliveryStatusModal qrUrl={scannedQr} onClose={() => setScannedQr(null)} />}
      {scanning && <BarcodeScanner onScan={handleScan} onClose={() => setScanning(false)} />}
    </div>
  );
}

function DispatchRow({ document, onOpen }: { document: LegalDocument; onOpen: () => void }) {
  const own = isOwn(document);
  const day = dayOf(document);
  const place = document.delivery?.delivery_address || document.counterpart.address;
  const destination = [[place?.street, place?.number].filter(Boolean).join(' '), place?.city].filter(Boolean).join(', ');
  const trackable = document.status === 'issued' && Boolean(document.aade_mark);
  const status = statusPill[document.status];
  const Icon = own ? Van : Truck;
  const content = (
    <>
      <span className="w-11 shrink-0 text-center">
        <span className="block text-xl font-semibold leading-none tabular-nums text-slate-900">{day ? Number(day.slice(8, 10)) : '—'}</span>
        <span className="mt-1 block text-xs tabular-nums text-slate-500">{document.delivery?.dispatch_time?.slice(0, 5) || (day ? new Date(`${day}T12:00:00`).toLocaleDateString('el-GR', { weekday: 'short' }) : '')}</span>
      </span>
      <span className="grid min-w-0 flex-1 gap-x-5 gap-y-1 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)] md:items-center">
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold text-slate-900">{document.counterpart.name || 'Χωρίς παραλήπτη'}</span>
          <span className="block truncate text-xs text-slate-500">{destination || 'Χωρίς διεύθυνση παράδοσης'}</span>
        </span>
        <span className="flex min-w-0 items-center gap-2 text-sm text-slate-700">
          <Icon size={16} className="shrink-0 text-slate-400" aria-hidden />
          <span className="truncate">{resolveLegalCarrierLabel(document.delivery) || resolveSbzDispatchMethod(document.delivery)}</span>
        </span>
        <span className="min-w-0">
          <span className="block font-mono text-sm font-semibold text-slate-900">{getLegalDocumentDisplayNumber(document)}</span>
          <span className="block truncate text-xs text-slate-500">{getLegalDocumentKindLabel(document.document_kind, document.aade_document_type)}</span>
        </span>
      </span>
      {trackable ? (
        <span className="flex shrink-0 items-center gap-1 text-sm font-semibold text-slate-600 group-hover:text-slate-900">
          <span className="max-sm:sr-only">Κατάσταση</span> <ChevronRight size={16} aria-hidden />
        </span>
      ) : <StatusPill tone={status.tone}>{status.label}</StatusPill>}
    </>
  );
  const layout = 'flex w-full items-center gap-4 px-4 py-3 text-left';
  return (
    <li>
      {trackable
        ? <button type="button" onClick={onOpen} className={`group transition-colors hover:bg-slate-50 ${layout}`}>{content}</button>
        : <div className={layout}>{content}</div>}
    </li>
  );
}
