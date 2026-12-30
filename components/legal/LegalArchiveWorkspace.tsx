import Spinner from '../ui/Spinner';
import { formatCount, formatNumber } from '../../utils/numberFormat';
import React, { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BadgeCheck,
  Ban,
  Building2,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Copy,
  Edit3,
  FileChartColumn,
  FileClock,
  FileText,
  Info,
  Link2,
  PackageCheck,
  PackageSearch,
  Paperclip,
  Plus,
  Printer,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  Send,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Truck,
  ScanLine,
  Undo2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  AadeVatRegistryResult,
  Customer,
  LegalArchiveFilterState,
  LegalArchiveLineMatch,
  LegalArchiveRecord,
  LegalDocument,
  LegalDocumentLine,
  LegalExternalItemAlias,
  LegalOrderLineAllocation,
  LegalOrderLinkMode,
  Order,
  Product,
  ProformaDocument,
  UserProfile,
} from '../../types';
import { canIssueCreditForInvoice } from '../../features/legal/sbz';
import {
  createDefaultLegalArchiveFilters,
  filterLegalArchiveRecords,
  getLegalArchiveStats,
  isUnissuedLegalDocument,
} from '../../features/legal/archive';
import { buildLegalFinancialReport } from '../../features/legal/financialReport';
import {
  canPrintLegalDocument,
  canPrintProforma,
  formatCountryDisplayName,
  getLegalDocumentDisplayNumber,
  isLegalDocumentEditable,
  isOfficialLegalDocumentPrint,
} from '../../utils/legalDocuments';
import { formatOrderId } from '../../utils/orderUtils';
import IssuedSkuSearch from './IssuedSkuSearch';
import LegalFinancialReportModal from './LegalFinancialReportModal';
import DeliveryStatusModal from './DeliveryStatusModal';
import BarcodeScanner from '../BarcodeScanner';
import EmptyState from '../ui/EmptyState';
import { Button, IconButton, INPUT, SearchField, SegmentedControl, StatusPill, TABLE_HEAD, TABLE_NUMBER, TABLE_ROW, type Tone } from '../ui/kit';
import { choiceClass, fieldLabelClass, inputBaseClass } from './issue/ui';

const PAGE_SIZE = 50;

const euroFormatter = new Intl.NumberFormat('el-GR', {
  style: 'currency',
  currency: 'EUR',
});
const money = (value: number) => euroFormatter.format(Number(value || 0));
const formatDate = (value?: string | null) => (value ? value.slice(0, 10).split('-').reverse().join('/') : '—');
const monthOf = (record: LegalArchiveRecord) => String(record.document.issue_date || '').slice(0, 7);
const monthLabel = (month: string) => (month ? new Date(`${month}-01T12:00:00`).toLocaleDateString('el-GR', { month: 'long', year: 'numeric' }) : 'Χωρίς ημερομηνία');
const FILTER_INPUT = `${INPUT} h-11 max-sm:text-base sm:h-10`;

const legalStatusLabel: Record<LegalDocument['status'], string> = {
  draft: 'Πρόχειρο',
  submitted: 'Ελέγχεται η έκδοση',
  issued: 'Εκδόθηκε',
  failed: 'Χρειάζεται διόρθωση',
  cancelled: 'Ακυρώθηκε',
};

const proformaStatusLabel: Record<ProformaDocument['status'], string> = {
  draft: 'Πρόχειρο',
  converted: 'Μετατράπηκε',
  void: 'Ακυρωμένο',
};

const datePresetLabel: Record<LegalArchiveFilterState['datePreset'], string> = {
  all: 'Όλες οι ημερομηνίες',
  today: 'Σήμερα',
  current_month: 'Τρέχων μήνας',
  previous_month: 'Προηγούμενος μήνας',
  last_3_months: 'Τελευταίοι 3 μήνες',
  last_6_months: 'Τελευταίοι 6 μήνες',
  last_12_months: 'Τελευταίοι 12 μήνες',
  specific_month: 'Συγκεκριμένος μήνας',
  custom: 'Προσαρμοσμένο εύρος',
};

const documentKindFilterLabel: Record<LegalArchiveFilterState['documentKind'], string> = {
  all: 'Όλοι οι τύποι',
  invoice: 'Τιμολόγια',
  credit: 'Πιστωτικά',
  delivery_note: 'Δελτία αποστολής',
  invoice_delivery: 'Τιμολόγια-ΔΑ',
  proforma: 'Προτιμολόγια',
};

const matchFilterLabel: Record<LegalArchiveFilterState['matchState'], string> = {
  all: 'Όλες οι αντιστοιχίσεις',
  matched: 'Πλήρως αντιστοιχισμένα',
  partial: 'Μερικώς αντιστοιχισμένα',
  ambiguous: 'Διπλές εγγραφές ΑΦΜ',
  unmatched: 'Χωρίς αντιστοίχιση',
  operational: 'Λειτουργικά παραστατικά',
};

const externalSourceFilterLabel: Record<LegalArchiveFilterState['externalSource'], string> = {
  all: 'Όλες οι πηγές',
  aade_sync: 'Συγχρονισμός ΑΑΔΕ',
  ilios: 'Έκδοση Ilios',
  proforma: 'Προτιμολόγια',
};

const customerOptionLabel = (customer: Customer) =>
  `${customer.full_name} · ΑΦΜ ${customer.vat_number || '—'}`;

const statusGlyph = {
  draft: { label: 'Πρόχειρο', tone: 'neutral', icon: FileClock },
  submitted: { label: 'Ελέγχεται η έκδοση', tone: 'warning', icon: Clock },
  sending: { label: 'Εκδίδεται', tone: 'info', icon: Spinner },
  issued: { label: 'Εκδόθηκε', tone: 'success', icon: Check },
  failed: { label: 'Χρειάζεται διόρθωση', tone: 'danger', icon: X },
  cancelled: { label: 'Ακυρώθηκε', tone: 'neutral', icon: Ban },
  converted: { label: 'Μετατράπηκε', tone: 'success', icon: Copy },
  void: { label: 'Ακυρωμένο', tone: 'neutral', icon: Ban },
} as const satisfies Record<string, { label: string; tone: Tone; icon: typeof Check }>;

const matchPresentation = {
  matched: {
    label: 'Πλήρης αντιστοίχιση',
    tone: 'success',
    icon: BadgeCheck,
  },
  partial: {
    label: 'Μερική αντιστοίχιση',
    tone: 'warning',
    icon: AlertTriangle,
  },
  ambiguous: {
    label: 'Διπλή εγγραφή ΑΦΜ',
    tone: 'warning',
    icon: AlertTriangle,
  },
  unmatched: {
    label: 'Δεν βρέθηκε αντιστοίχιση',
    tone: 'danger',
    icon: AlertTriangle,
  },
  operational: {
    label: 'Λειτουργικό παραστατικό',
    tone: 'neutral',
    icon: Truck,
  },
} as const satisfies Record<string, { label: string; tone: Tone; icon: typeof Check }>;

const externalSourcePresentation: Record<LegalArchiveFilterState['externalSource'], string> = {
  all: 'Όλες οι πηγές',
  aade_sync: 'Συγχρονισμός ΑΑΔΕ',
  ilios: 'Έκδοση Ilios',
  proforma: 'Προτιμολόγιο',
};

/** Type is told by its name and icon; only a credit note takes a colour, because it reverses money. */
const documentPresentation = {
  invoice: { label: 'Τιμολόγιο Πώλησης', short: 'Τιμολόγιο', icon: ReceiptText, credit: false },
  credit: { label: 'Πιστωτικό Τιμολόγιο', short: 'Πιστωτικό', icon: Undo2, credit: true },
  delivery_note: { label: 'Δελτίο Αποστολής', short: 'Δελτίο', icon: Truck, credit: false },
  invoice_delivery: { label: 'Τιμολόγιο - Δελτίο Αποστολής', short: 'Τιμ.-ΔΑ', icon: PackageCheck, credit: false },
  service_invoice: { label: 'Τιμολόγιο Παροχής Υπηρεσιών', short: 'ΤΠΥ', icon: Sparkles, credit: false },
  proforma: { label: 'Προτιμολόγιο', short: 'Προτιμολ.', icon: FileClock, credit: false },
} as const;

function getDocumentPresentation(record: LegalArchiveRecord) {
  if (record.source === 'proforma') return documentPresentation.proforma;
  const document = record.document as LegalDocument;
  if (document.aade_document_type === '2.1') return documentPresentation.service_invoice;
  return documentPresentation[document.document_kind];
}

interface AliasEditorProps {
  record: LegalArchiveRecord;
  match: LegalArchiveLineMatch;
  products: Product[];
  busy: boolean;
  onSave: (record: LegalArchiveRecord, match: LegalArchiveLineMatch, productSku: string, variantSuffix: string) => void;
  onDelete: (alias: LegalExternalItemAlias) => void;
}

function AliasEditor({ record, match, products, busy, onSave, onDelete }: AliasEditorProps) {
  const [productSku, setProductSku] = useState(match.masterSku || '');
  const [variantSuffix, setVariantSuffix] = useState(match.variantSuffix || '');
  const product = products.find((item) => item.sku.toLocaleLowerCase('el-GR') === productSku.toLocaleLowerCase('el-GR'));
  const listId = `archive-products-${record.id}-${match.line.id}`;

  useEffect(() => {
    setProductSku(match.masterSku || '');
    setVariantSuffix(match.variantSuffix || '');
  }, [match.masterSku, match.variantSuffix]);

  if (!match.rawItemCode) {
    return (
      <div className="text-xs text-slate-500">
        Η ΑΑΔΕ δεν παρέχει κωδικό είδους για αυτή τη γραμμή. Δεν δημιουργείται τεχνητός κωδικός προϊόντος· συνδέστε παραγγελία για ασφαλή αναγνώριση.
      </div>
    );
  }

  return (
    <div className="grid gap-3 border-l-2 border-amber-400 pl-3 sm:grid-cols-[minmax(0,1fr)_minmax(110px,180px)_auto]">
      <label className="min-w-0">
        <span className={fieldLabelClass}>Προϊόν καταλόγου</span>
        <input
          value={productSku}
          onChange={(event) => {
            setProductSku(event.target.value.trim());
            setVariantSuffix('');
          }}
          list={listId}
          placeholder="Κωδικός ή περιγραφή"
          className={inputBaseClass}
        />
        <datalist id={listId}>
          {products.map((item) => (
            <option key={item.sku} value={item.sku}>{item.description || item.category}</option>
          ))}
        </datalist>
      </label>
      <label>
        <span className={fieldLabelClass}>Παραλλαγή</span>
        <select
          value={variantSuffix}
          onChange={(event) => setVariantSuffix(event.target.value)}
          disabled={!product}
          className={inputBaseClass}
        >
          <option value="">Βασικό</option>
          {(product?.variants || []).filter((variant) => variant.suffix).map((variant) => (
            <option key={variant.suffix} value={variant.suffix}>{variant.suffix} · {variant.description}</option>
          ))}
        </select>
      </label>
      <div className="flex items-end gap-2">
        <Button
          disabled={!product || busy}
          onClick={() => onSave(record, match, product!.sku, variantSuffix)}
          className="max-sm:h-11"
        >
          {busy ? <Spinner size={15} /> : match.alias ? 'Ενημέρωση' : 'Αποθήκευση'}
        </Button>
        {match.alias && (
          <IconButton icon={X} label="Διαγραφή κανόνα" danger bordered disabled={busy} onClick={() => onDelete(match.alias!)} />
        )}
      </div>
    </div>
  );
}

function VatRegistryCard({
  vatNumber,
  country,
  ready,
  customerLinked,
  autoLookup,
  onLookup,
  onLookupOfficial,
  onApply,
}: {
  vatNumber?: string | null;
  country?: string | null;
  ready: boolean;
  customerLinked: boolean;
  autoLookup: boolean;
  onLookup: (vatNumber: string) => Promise<AadeVatRegistryResult>;
  onLookupOfficial: (vatNumber: string, referenceDate?: string) => Promise<AadeVatRegistryResult>;
  onApply: (result: AadeVatRegistryResult) => void;
}) {
  const [referenceDate, setReferenceDate] = useState('');
  const [result, setResult] = useState<AadeVatRegistryResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const autoLookupVatRef = useRef('');
  const normalizedVat = String(vatNumber || '').replace(/^EL/i, '').replace(/\D/g, '');
  const isGreekVat = !country || ['GR', 'EL'].includes(country.toUpperCase());
  const todayDate = new Date().toISOString().slice(0, 10);
  const earliestReferenceDate = (() => {
    const date = new Date();
    date.setUTCFullYear(date.getUTCFullYear() - 3);
    return date.toISOString().slice(0, 10);
  })();
  const isOfficialResult = result?.source === 'aade_registry';
  const resultSourceLabel = isOfficialResult
    ? 'Επίσημο Μητρώο ΑΑΔΕ'
    : result?.source === 'vatcomply'
      ? 'VATComply / VIES'
      : 'VIES Ευρωπαϊκής Επιτροπής';

  const runLookup = useCallback(async (official = false) => {
    if (!isGreekVat || !normalizedVat) return;
    setLoading(true);
    setError('');
    try {
      setResult(official
        ? await onLookupOfficial(normalizedVat, referenceDate || undefined)
        : await onLookup(normalizedVat));
    } catch (lookupError: any) {
      setResult(null);
      setError(lookupError?.message || 'Η εύρεση στοιχείων ΑΦΜ απέτυχε.');
    } finally {
      setLoading(false);
    }
  }, [isGreekVat, normalizedVat, onLookup, onLookupOfficial, referenceDate]);

  useEffect(() => {
    if (!autoLookup || !isGreekVat || normalizedVat.length !== 9 || autoLookupVatRef.current === normalizedVat) return;
    autoLookupVatRef.current = normalizedVat;
    void runLookup(false);
  }, [autoLookup, isGreekVat, normalizedVat, runLookup]);

  return (
    <div className="border-t border-slate-200 pt-4">
      <div className="flex flex-wrap items-end gap-2">
        <button
          type="button"
          onClick={() => void runLookup(false)}
          disabled={!isGreekVat || normalizedVat.length !== 9 || loading}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-10"
        >
          {loading ? <Spinner size={14} /> : <Building2 size={14} />}
          Εύρεση στοιχείων ΑΦΜ
        </button>
        {ready && (
          <>
            <label className="min-w-40">
              <span className="mb-1.5 block text-xs font-semibold text-slate-600">
                Ημερομηνία επίσημου ελέγχου
              </span>
              <input
                type="date"
                value={referenceDate}
                onChange={(event) => setReferenceDate(event.target.value)}
                min={earliestReferenceDate}
                max={todayDate}
                className={inputBaseClass}
              />
            </label>
            <button
              type="button"
              onClick={() => void runLookup(true)}
              disabled={!isGreekVat || normalizedVat.length !== 9 || loading}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-10"
            >
              <BadgeCheck size={14} />
              Επίσημος έλεγχος ΑΑΔΕ
            </button>
          </>
        )}
      </div>
      <div className="mt-2 text-xs leading-5 text-slate-500">
        {!isGreekVat
          ? 'Η συγκεκριμένη εύρεση αφορά ελληνικά ΑΦΜ. Για αλλοδαπό αντισυμβαλλόμενο διατηρούνται τα στοιχεία του παραστατικού.'
          : ready
          ? 'Η άμεση εύρεση μέσω VIES λειτουργεί ανεξάρτητα. Ο επίσημος έλεγχος ΑΑΔΕ προσθέτει ενεργότητα, ΔΟΥ, καθεστώς ΦΠΑ και δραστηριότητες.'
          : 'Η άμεση εύρεση επωνυμίας και διεύθυνσης μέσω VIES λειτουργεί χωρίς κωδικούς. Οι ειδικοί κωδικοί Μητρώου ΑΑΔΕ χρειάζονται μόνο για τον επίσημο εμπλουτισμένο έλεγχο.'}
      </div>

      {error && (
        <div className="mt-3 rounded-xl border border-red-300 bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-800">
          {error}
        </div>
      )}

      {result && (
        <div className="mt-3 space-y-3 border-l-2 border-slate-300 pl-4">
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill tone={result.active === true ? 'success' : result.active === false ? 'danger' : 'neutral'}>
              {isOfficialResult
                ? result.active === true
                  ? 'Ενεργό ΑΦΜ'
                  : result.active === false
                    ? 'Ανενεργό ΑΦΜ'
                    : 'Άγνωστη κατάσταση'
                : 'Βρέθηκαν δημόσια στοιχεία'}
            </StatusPill>
            <span className="text-xs text-slate-500">
              {resultSourceLabel}{isOfficialResult ? ` · στοιχεία στις ${result.referenceDate}` : ''}
            </span>
          </div>
          <div>
            <div className="font-semibold text-slate-900">{result.businessName || 'Χωρίς διαθέσιμη επωνυμία'}</div>
            {result.tradeName && <div className="text-sm text-slate-600">{result.tradeName}</div>}
          </div>
          <div className="grid gap-2 text-xs sm:grid-cols-2">
            {isOfficialResult && (
              <>
                <div><span className="text-slate-500">ΔΟΥ:</span> {result.taxOfficeCode || '—'} {result.taxOfficeDescription || ''}</div>
                <div><span className="text-slate-500">Μορφή:</span> {result.legalStatus || result.personType || '—'}</div>
                <div><span className="text-slate-500">Ιδιότητα:</span> {result.businessStatus || '—'}</div>
                <div><span className="text-slate-500">Κανονικό καθεστώς ΦΠΑ:</span> {result.normalVatRegime === true ? 'Ναι' : result.normalVatRegime === false ? 'Όχι' : '—'}</div>
                <div><span className="text-slate-500">Έναρξη:</span> {result.registrationDate || '—'}</div>
                <div><span className="text-slate-500">Διακοπή:</span> {result.stopDate || '—'}</div>
              </>
            )}
            <div className="sm:col-span-2">
              <span className="text-slate-500">Έδρα:</span>{' '}
              {[result.address.street, result.address.number, result.address.postalCode, result.address.city].filter(Boolean).join(', ') || '—'}
            </div>
          </div>
          {!isOfficialResult && (
            <div className="text-xs text-slate-500">
              Η ενεργότητα, η ΔΟΥ, το καθεστώς ΦΠΑ και οι δραστηριότητες επιβεβαιώνονται μόνο από το επίσημο Μητρώο ΑΑΔΕ.
            </div>
          )}
          {result.activities.length > 0 && (
            <div>
              <div className="mb-1 text-xs font-semibold text-slate-600">Δραστηριότητες</div>
              <div className="space-y-1">
                {result.activities.map((activity, index) => (
                  <div key={`${activity.code}-${index}`} className="text-xs text-slate-700">
                    <span className="font-mono font-semibold">{activity.code}</span>
                    {' · '}{activity.description}
                    {activity.kindDescription ? ` · ${activity.kindDescription}` : ''}
                  </div>
                ))}
              </div>
            </div>
          )}
          <div className="flex justify-end">
            <Button onClick={() => onApply(result)} className="max-sm:h-11">
              {customerLinked ? 'Ενημέρωση συνδεδεμένου πελάτη' : 'Δημιουργία πελάτη και σύνδεση'}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function orderLineKey(order: Order, index: number): string {
  const item = order.items[index];
  return item.line_id || `${index}:${item.sku}:${item.variant_suffix || ''}`;
}

function OrderLinkEditor({
  record,
  orders,
  busy,
  onSave,
}: {
  record: LegalArchiveRecord;
  orders: Order[];
  busy: boolean;
  onSave: (
    link: { orderId: string; mode: LegalOrderLinkMode; allocations: LegalOrderLineAllocation[] } | null,
  ) => void;
}) {
  const storedMode = record.document.order_link_mode || 'whole';
  const storedAllocations = record.document.order_line_allocations || [];
  const [orderId, setOrderId] = useState(record.linkedOrder?.id || '');
  const [mode, setMode] = useState<LegalOrderLinkMode>(storedMode);
  const [allocations, setAllocations] = useState<LegalOrderLineAllocation[]>(storedAllocations);
  const selectedOrder = orders.find((order) => order.id === orderId);

  useEffect(() => {
    setOrderId(record.linkedOrder?.id || '');
    setMode(record.document.order_link_mode || 'whole');
    setAllocations(record.document.order_line_allocations || []);
  }, [
    record.key,
    record.linkedOrder?.id,
    record.document.order_link_mode,
    record.document.order_line_allocations,
  ]);

  const toggleLine = (order: Order, index: number) => {
    const item = order.items[index];
    const key = orderLineKey(order, index);
    setAllocations((current) => current.some((allocation) => allocation.orderLineKey === key)
      ? current.filter((allocation) => allocation.orderLineKey !== key)
      : [...current, {
          orderLineKey: key,
          sku: item.sku,
          variantSuffix: item.variant_suffix || null,
          quantity: Number(item.quantity || 0),
        }]);
  };

  const setLineQuantity = (key: string, quantity: number, maximum: number) => {
    const safeQuantity = Math.max(0, Math.min(maximum, quantity || 0));
    setAllocations((current) => current.map((allocation) =>
      allocation.orderLineKey === key ? { ...allocation, quantity: safeQuantity } : allocation
    ));
  };

  return (
    <div className="space-y-3">
      <select
        value={orderId}
        onChange={(event) => {
          setOrderId(event.target.value);
          setMode('whole');
          setAllocations([]);
        }}
        disabled={busy}
        aria-label="Παραγγελία"
        className={inputBaseClass}
      >
        <option value="">Επιλέξτε παραγγελία</option>
        {orders.map((order) => (
          <option key={order.id} value={order.id}>
            {formatOrderId(order.id)} · {order.created_at.slice(0, 10)} · {money(order.total_price)}
            {record.autoOrderCandidate?.id === order.id ? ' · πλήρης συμφωνία' : ''}
          </option>
        ))}
      </select>

      {selectedOrder && (
        <>
          <SegmentedControl<LegalOrderLinkMode>
            label="Τρόπος σύνδεσης"
            value={mode}
            onChange={(next) => {
              setMode(next);
              if (next === 'whole') setAllocations([]);
            }}
            options={[
              { value: 'whole', label: 'Ολόκληρη παραγγελία' },
              { value: 'partial', label: 'Επιλεγμένες γραμμές' },
            ]}
          />

          {mode === 'partial' && (
            <div className="max-h-64 divide-y divide-slate-100 overflow-y-auto border-y border-slate-200">
              {selectedOrder.items.map((item, index) => {
                const key = orderLineKey(selectedOrder, index);
                const allocation = allocations.find((candidate) => candidate.orderLineKey === key);
                return (
                  <div key={key} className="grid grid-cols-[auto_minmax(0,1fr)_84px] items-center gap-2.5 px-1 py-1.5">
                    <input
                      type="checkbox"
                      checked={!!allocation}
                      onChange={() => toggleLine(selectedOrder, index)}
                      className="h-4 w-4 shrink-0 accent-ink"
                    />
                    <div className="min-w-0 text-xs">
                      <div className="truncate font-mono font-semibold text-slate-900">{item.sku}{item.variant_suffix || ''}</div>
                      <div className="truncate text-slate-500">{item.product_details?.description || item.notes || 'Γραμμή παραγγελίας'}</div>
                    </div>
                    <input
                      type="number"
                      min="0"
                      max={item.quantity}
                      step="0.01"
                      disabled={!allocation}
                      value={allocation?.quantity ?? ''}
                      onChange={(event) => setLineQuantity(key, Number(event.target.value), Number(item.quantity || 0))}
                      aria-label={`Ποσότητα ${item.sku}`}
                      className="h-10 w-full rounded-lg border border-slate-200 bg-white px-2 text-right text-base font-semibold tabular-nums outline-hidden focus:border-laurel-500 focus:ring-2 focus:ring-laurel-500/20 disabled:bg-slate-50 sm:h-8 sm:text-xs"
                    />
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <Button
              disabled={busy || (mode === 'partial' && !allocations.some((allocation) => allocation.quantity > 0))}
              onClick={() => onSave({
                orderId: selectedOrder.id,
                mode,
                allocations: mode === 'partial'
                  ? allocations.filter((allocation) => allocation.quantity > 0)
                  : [],
              })}
              className="max-sm:h-11"
            >
              Αποθήκευση σύνδεσης
            </Button>
            {record.linkedOrder && (
              <Button variant="quiet" disabled={busy} onClick={() => onSave(null)} className="max-sm:h-11">Αφαίρεση</Button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

interface LegalArchiveWorkspaceProps {
  readOnlyMaintenance?: boolean;
  initialRecordId?: string | null;
  records: LegalArchiveRecord[];
  customers: Customer[];
  products: Product[];
  sellers: UserProfile[];
  registryLookupReady: boolean;
  loading: boolean;
  mutating: boolean;
  initialQuery?: string;
  onCreate: () => void;
  onOpenLegal: (document: LegalDocument) => void;
  onPrintLegal: (document: LegalDocument) => void;
  onSubmitLegal: (document: LegalDocument) => void;
  onCancelLegal: (document: LegalDocument) => void;
  onCreditLegal?: (document: LegalDocument) => void;
  onReconcileLegal?: (document: LegalDocument) => void;
  onAttachLegal?: (document: LegalDocument, file: File) => void;
  onDeleteLegal: (document: LegalDocument) => void;
  onEditProforma: (document: ProformaDocument) => void;
  onPrintProforma: (document: ProformaDocument) => void;
  onConvertProforma: (document: ProformaDocument) => void;
  onVoidProforma: (document: ProformaDocument) => void;
  onDeleteProforma: (document: ProformaDocument) => void;
  onLinkCustomer: (record: LegalArchiveRecord, customerId: string | null) => void;
  onLinkOrder: (
    record: LegalArchiveRecord,
    link: { orderId: string; mode: LegalOrderLinkMode; allocations: LegalOrderLineAllocation[] } | null,
  ) => void;
  onLinkSeller: (record: LegalArchiveRecord, sellerId: string | null) => void;
  onLinkDeliveryNote: (record: LegalArchiveRecord, deliveryDocumentId: string | null) => void;
  onLookupVat: (vatNumber: string) => Promise<AadeVatRegistryResult>;
  onLookupOfficialVat: (vatNumber: string, referenceDate?: string) => Promise<AadeVatRegistryResult>;
  onApplyVat: (record: LegalArchiveRecord, result: AadeVatRegistryResult) => void;
  onSaveAlias: (record: LegalArchiveRecord, match: LegalArchiveLineMatch, productSku: string, variantSuffix: string) => void;
  onDeleteAlias: (alias: LegalExternalItemAlias) => void;
}

type ArchiveActionTone = 'print' | 'open' | 'submit' | 'retry' | 'credit' | 'check' | 'convert' | 'attach' | 'danger';

function ArchiveActionButton({
  children,
  onClick,
  disabled,
  tone = 'open',
  title,
  compact = false,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  tone?: ArchiveActionTone;
  title?: string;
  compact?: boolean;
}) {
  const tones: Record<ArchiveActionTone, string> = {
    print: 'text-slate-700 hover:bg-slate-100 hover:text-slate-900',
    open: 'text-slate-700 hover:bg-slate-100 hover:text-slate-900',
    submit: 'text-slate-900 hover:bg-slate-100',
    retry: 'text-amber-700 hover:bg-amber-50',
    credit: 'text-slate-700 hover:bg-slate-100 hover:text-slate-900',
    check: 'text-slate-700 hover:bg-slate-100 hover:text-slate-900',
    convert: 'text-slate-700 hover:bg-slate-100 hover:text-slate-900',
    attach: 'text-slate-700 hover:bg-slate-100 hover:text-slate-900',
    danger: 'text-red-700 hover:bg-red-50',
  };
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={title}
      className={`inline-flex items-center justify-center font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-35 ${
        compact
          ? 'h-11 w-11 rounded-lg lg:h-8 lg:w-8'
          : 'min-h-11 gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-sm sm:min-h-9'
      } ${tones[tone]}`}
    >
      {children}
    </button>
  );
}

function CreditLinkGlyph({
  kind,
  documentId,
  title,
  active,
  onHoverChange,
}: {
  kind: 'origin' | 'credit';
  documentId: string;
  title: string;
  active?: boolean;
  onHoverChange: (hovering: boolean) => void;
}) {
  const Icon = kind === 'origin' ? ReceiptText : Undo2;
  return (
    <span
      data-credit-node={`${kind}:${documentId}`}
      title={title}
      aria-label={title}
      tabIndex={0}
      onMouseEnter={() => onHoverChange(true)}
      onMouseLeave={() => onHoverChange(false)}
      onFocus={() => onHoverChange(true)}
      onBlur={() => onHoverChange(false)}
      className={`inline-flex h-6 w-6 shrink-0 cursor-help items-center justify-center rounded-full border outline-hidden transition-colors ${
        kind === 'origin'
          ? 'border-slate-300 bg-white text-slate-600'
          : 'border-red-200 bg-red-50 text-red-700'
      } ${active ? 'ring-2 ring-laurel-500/60' : 'hover:ring-1 hover:ring-laurel-500/60 focus-visible:ring-2 focus-visible:ring-laurel-500/60'}`}
    >
      <Icon size={13} strokeWidth={2.4} />
    </span>
  );
}

function SelectionCheckbox({
  checked,
  indeterminate = false,
  label,
  onChange,
}: {
  checked: boolean;
  indeterminate?: boolean;
  label: string;
  onChange: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (inputRef.current) inputRef.current.indeterminate = indeterminate;
  }, [indeterminate]);
  return (
    <input
      ref={inputRef}
      type="checkbox"
      checked={checked}
      onChange={onChange}
      aria-label={label}
      title={label}
      className="block h-4 w-4 cursor-pointer accent-ink"
    />
  );
}

function creditThreadPath(x1: number, y1: number, x2: number, y2: number) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy) || 1;
  const bow = Math.min(38, dist * 0.22);
  const mx = (x1 + x2) / 2 + (-dy / dist) * bow;
  const my = (y1 + y2) / 2 + (dx / dist) * bow;
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}

export default function LegalArchiveWorkspace(props: LegalArchiveWorkspaceProps) {
  const [filters, setFilters] = useState<LegalArchiveFilterState>(createDefaultLegalArchiveFilters);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [editingAliases, setEditingAliases] = useState<Set<string>>(new Set());
  const [linkTabs, setLinkTabs] = useState<Record<string, 'party' | 'order'>>({});
  const [creditThread, setCreditThread] = useState<{ originId: string; creditIds: string[] } | null>(null);
  const [threadPaths, setThreadPaths] = useState<string[]>([]);
  const listFrameRef = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(1);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [reportKeys, setReportKeys] = useState<string[] | null>(null);
  const deferredFilters = useDeferredValue(filters);

  const filtered = useMemo(
    () => filterLegalArchiveRecords(props.records, deferredFilters),
    [props.records, deferredFilters],
  );
  const stats = useMemo(() => getLegalArchiveStats(filtered), [filtered]);
  const sourceCounts = useMemo(() => props.records.reduce((counts, record) => {
    if (record.source === 'legal' && isUnissuedLegalDocument(record.document as LegalDocument)) counts.drafts += 1;
    else counts[record.source] += 1;
    return counts;
  }, { legal: 0, drafts: 0, proforma: 0 }), [props.records]);
  const sectionTotal = filters.scope === 'drafts'
    ? sourceCounts.drafts
    : filters.scope === 'proforma'
      ? sourceCounts.proforma
      : filters.scope === 'legal'
        ? sourceCounts.legal
        : sourceCounts.legal + sourceCounts.proforma;
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageRecords = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  // Με χρονολογική σειρά το αρχείο διαβάζεται σαν βιβλίο: μήνας, υποσύνολο, παραστατικά.
  const byMonth = deferredFilters.sort === 'date_desc' || deferredFilters.sort === 'date_asc';
  const monthStats = useMemo(() => {
    const groups = new Map<string, LegalArchiveRecord[]>();
    if (byMonth) for (const record of filtered) {
      const month = monthOf(record);
      const group = groups.get(month);
      if (group) group.push(record); else groups.set(month, [record]);
    }
    return new Map([...groups].map(([month, records]) => [month, getLegalArchiveStats(records)]));
  }, [filtered, byMonth]);
  const monthStart = (index: number) => {
    if (!byMonth) return null;
    const month = monthOf(pageRecords[index]);
    return index === 0 || monthOf(pageRecords[index - 1]) !== month ? { month, stats: monthStats.get(month) } : null;
  };
  const selectedRecords = useMemo(
    () => props.records.filter((record) => selectedKeys.has(record.key)),
    [props.records, selectedKeys],
  );
  const selectionTotals = useMemo(
    () => buildLegalFinancialReport({ records: selectedRecords, periodLabel: '' }).totals,
    [selectedRecords],
  );
  const filteredSelectedCount = useMemo(
    () => filtered.reduce((count, record) => count + (selectedKeys.has(record.key) ? 1 : 0), 0),
    [filtered, selectedKeys],
  );
  const allFilteredSelected = filtered.length > 0 && filteredSelectedCount === filtered.length;
  const toggleSelected = (key: string) => {
    setSelectedKeys((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const toggleAllFiltered = () => {
    setSelectedKeys((current) => {
      const next = new Set(current);
      filtered.forEach((record) => {
        if (allFilteredSelected) next.delete(record.key);
        else next.add(record.key);
      });
      return next;
    });
  };

  useEffect(() => setPage(1), [filters]);
  useEffect(() => setPage((current) => Math.min(current, totalPages)), [totalPages]);
  useEffect(() => {
    const query = props.initialQuery || '';
    setFilters((current) => current.query === query ? current : ({ ...current, query }));
  }, [props.initialQuery]);
  useEffect(() => {
    if (!props.initialRecordId) return;
    const index = filtered.findIndex((record) => record.id === props.initialRecordId);
    if (index < 0) return;
    setPage(Math.floor(index / PAGE_SIZE) + 1);
    setExpanded((current) => new Set(current).add(filtered[index].key));
  }, [props.initialRecordId, filtered]);

  const activeFilterChips: Array<{
    key: string;
    label: string;
    clear: Partial<LegalArchiveFilterState>;
  }> = [];
  if (filters.datePreset !== 'all') {
    const rangeDetail = filters.datePreset === 'specific_month' && filters.month
      ? ` · ${filters.month}`
      : filters.datePreset === 'custom'
        ? ` · ${filters.dateFrom || '…'} έως ${filters.dateTo || '…'}`
        : '';
    activeFilterChips.push({
      key: 'date',
      label: `${datePresetLabel[filters.datePreset]}${rangeDetail}`,
      clear: { datePreset: 'all', dateFrom: '', dateTo: '', month: '' },
    });
  }
  if (filters.customerId || filters.customerQuery) {
    const selectedCustomer = props.customers.find((customer) => customer.id === filters.customerId);
    activeFilterChips.push({
      key: 'customer',
      label: selectedCustomer ? customerOptionLabel(selectedCustomer) : `Πελάτης: ${filters.customerQuery}`,
      clear: { customerId: '', customerQuery: '' },
    });
  }
  if (filters.documentKind !== 'all') {
    activeFilterChips.push({
      key: 'document-kind',
      label: documentKindFilterLabel[filters.documentKind],
      clear: { documentKind: 'all' },
    });
  }
  if (filters.status !== 'all') {
    const label = filters.status in legalStatusLabel
      ? legalStatusLabel[filters.status as LegalDocument['status']]
      : proformaStatusLabel[filters.status as ProformaDocument['status']];
    activeFilterChips.push({ key: 'status', label, clear: { status: 'all' } });
  }
  if (filters.externalSource !== 'all') {
    activeFilterChips.push({
      key: 'source',
      label: externalSourceFilterLabel[filters.externalSource],
      clear: { externalSource: 'all' },
    });
  }
  if (filters.matchState !== 'all') {
    activeFilterChips.push({
      key: 'match',
      label: matchFilterLabel[filters.matchState],
      clear: { matchState: 'all' },
    });
  }
  if (filters.productSku) {
    const selectedProduct = props.products.find((product) => product.sku === filters.productSku);
    activeFilterChips.push({
      key: 'product',
      label: selectedProduct
        ? `${selectedProduct.sku} · ${selectedProduct.description || selectedProduct.category}`
        : filters.productSku,
      clear: { productSku: '' },
    });
  }
  const activeFilterCount = activeFilterChips.length;

  const toggleExpanded = (key: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const resetFilters = () => {
    setFilters(createDefaultLegalArchiveFilters());
    setAdvancedOpen(false);
  };

  const issuedCreditsByOrigin = useMemo(() => {
    const map = new Map<string, LegalDocument[]>();
    for (const record of props.records) {
      if (record.source !== 'legal') continue;
      const document = record.document as LegalDocument;
      if (document.document_kind !== 'credit' || !document.credited_document_id || document.status !== 'issued') continue;
      const current = map.get(document.credited_document_id) || [];
      current.push(document);
      map.set(document.credited_document_id, current);
    }
    return map;
  }, [props.records]);

  const [deliveryStatusDocument, setDeliveryStatusDocument] = useState<LegalDocument | null>(null);
  const [scannedDeliveryQr, setScannedDeliveryQr] = useState<string | null>(null);
  const [scopeHelpOpen, setScopeHelpOpen] = useState(false);
  const [skuSearchOpen, setSkuSearchOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  /** A scanned QR: our own note (by its AADE or provider QR) opens its movement; otherwise a supplier's note to receive. */
  const handleDeliveryQrScan = (raw: string) => {
    const text = raw.trim();
    const own = props.records.find((record) => record.source === 'legal'
      && [(record.document as LegalDocument).provider_mydata_url, (record.document as LegalDocument).qr_url].some((url) => url && url.trim() === text));
    if (own) setDeliveryStatusDocument(own.document as LegalDocument);
    else setScannedDeliveryQr(text);
  };
  const creditEligibleIds = useMemo(() => {
    const legalRecords = props.records.filter((record) => record.source === 'legal');
    const documents = legalRecords.map((record) => record.document as LegalDocument);
    const allLines = legalRecords.flatMap((record) => record.lines as LegalDocumentLine[]);
    return new Set(
      legalRecords
        .filter((record) => canIssueCreditForInvoice(record.document as LegalDocument, record.lines as LegalDocumentLine[], documents, allLines))
        .map((record) => record.document.id),
    );
  }, [props.records]);

  const pageRecordKeys = pageRecords.map((record) => record.key).join('|');
  useLayoutEffect(() => {
    const frame = listFrameRef.current;
    const clearPaths = () => setThreadPaths((current) => current.length ? [] : current);
    if (!creditThread || !frame) {
      clearPaths();
      return undefined;
    }

    const visibleNode = (kind: 'origin' | 'credit', id: string) => {
      const nodes = Array.from(frame.querySelectorAll<HTMLElement>(`[data-credit-node="${kind}:${id}"]`));
      return nodes.find((node) => {
        const box = node.getBoundingClientRect();
        return box.width > 0 && box.height > 0;
      }) || null;
    };

    const measure = () => {
      const origin = visibleNode('origin', creditThread.originId);
      if (!origin) {
        clearPaths();
        return;
      }
      const root = frame.getBoundingClientRect();
      const originBox = origin.getBoundingClientRect();
      const x1 = originBox.left + originBox.width / 2 - root.left;
      const y1 = originBox.top + originBox.height / 2 - root.top;
      const paths = creditThread.creditIds.flatMap((creditId) => {
        const credit = visibleNode('credit', creditId);
        if (!credit) return [];
        const box = credit.getBoundingClientRect();
        return [creditThreadPath(x1, y1, box.left + box.width / 2 - root.left, box.top + box.height / 2 - root.top)];
      });
      setThreadPaths((current) => (
        current.length === paths.length && current.every((item, index) => item === paths[index])
          ? current
          : paths
      ));
    };

    measure();
    frame.addEventListener('scroll', measure, true);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      frame.removeEventListener('scroll', measure, true);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [creditThread, pageRecordKeys, expanded]);

  const matchDetailLabel = (record: LegalArchiveRecord) => {
    const unresolvedLines = record.lineMatches.filter((line) => line.method === 'none').length;
    const customerMissing = record.customerMatch.state === 'unmatched';
    if (record.matchState === 'partial') {
      if (customerMissing && unresolvedLines) return `Λείπουν πελάτης και ${formatNumber(unresolvedLines)} ${unresolvedLines === 1 ? 'προϊόν' : 'προϊόντα'}`;
      if (customerMissing) return 'Δεν συνδέθηκε πελάτης';
      return `${unresolvedLines} ${unresolvedLines === 1 ? 'προϊόν χωρίς αντιστοίχιση' : 'προϊόντα χωρίς αντιστοίχιση'}`;
    }
    if (record.matchState === 'ambiguous') return 'Πολλαπλές εγγραφές με ίδιο ΑΦΜ';
    if (record.matchState === 'operational') {
      return 'Το Δελτίο Αποστολής είναι παραστατικό διακίνησης και δεν επηρεάζει την αξιολόγηση εμπορικών αντιστοιχίσεων.';
    }
    return matchPresentation[record.matchState].label;
  };

  const renderMatchBadge = (record: LegalArchiveRecord) => {
    const presentation = matchPresentation[record.matchState];
    const Icon = presentation.icon;
    const label = matchDetailLabel(record);
    return (
      <span title={label} className="inline-flex max-w-full">
        <StatusPill tone={presentation.tone} className="max-w-full">
          <Icon size={13} className="shrink-0" aria-hidden /> <span className="truncate">{record.matchState === 'operational' ? presentation.label : label}</span>
        </StatusPill>
      </span>
    );
  };

  const legalStatusKey = (document: LegalDocument) => (
    document.provider_state === 'unknown'
      ? 'submitted'
      : document.provider_state === 'sending'
        ? 'sending'
        : document.status
  );

  const renderStatus = (record: LegalArchiveRecord) => {
    const key = record.source === 'legal'
      ? legalStatusKey(record.document as LegalDocument)
      : (record.document as ProformaDocument).status;
    const glyph = statusGlyph[key as keyof typeof statusGlyph] || statusGlyph.draft;
    const Icon = glyph.icon;
    if (key === 'issued') return <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-slate-600"><Icon size={14} className="text-emerald-600" aria-hidden /> {glyph.label}</span>;
    return (
      <StatusPill tone={glyph.tone}>
        <Icon size={13} aria-hidden /> {glyph.label}
      </StatusPill>
    );
  };

  /** `short`: the narrow ledger shows an abbreviation, with the full name as tooltip. */
  const renderDocumentType = (record: LegalArchiveRecord, short = false) => {
    const presentation = getDocumentPresentation(record);
    const Icon = presentation.icon;
    return (
      <span title={presentation.label} className={`inline-flex min-w-0 items-start gap-1.5 text-xs leading-snug ${presentation.credit ? 'font-semibold text-red-700' : 'text-slate-700'}`}>
        <Icon size={14} className={`mt-px shrink-0 ${presentation.credit ? '' : 'text-slate-400'}`} aria-hidden /> {short ? (
          <>
            <span className="whitespace-nowrap @min-[70rem]/ledger:hidden" aria-hidden>{presentation.short}</span>
            <span className="sr-only @min-[70rem]/ledger:not-sr-only">{presentation.label}</span>
          </>
        ) : <span>{presentation.label}</span>}
      </span>
    );
  };

  const renderCreditPairGlyph = (record: LegalArchiveRecord) => {
    if (record.source !== 'legal') return null;
    const document = record.document as LegalDocument;
    if (document.document_kind === 'credit' && document.credited_document_id && document.status === 'issued') {
      const origin = props.records.find((item) => item.source === 'legal' && item.document.id === document.credited_document_id);
      const originNumber = origin ? getLegalDocumentDisplayNumber(origin.document) : 'αρχικό τιμολόγιο';
      return (
        <CreditLinkGlyph
          kind="credit"
          documentId={document.id}
          title={`Πιστωτικό του ${originNumber}`}
          active={creditThread?.originId === document.credited_document_id && creditThread.creditIds.includes(document.id)}
          onHoverChange={(hovering) => setCreditThread(hovering ? { originId: document.credited_document_id!, creditIds: [document.id] } : null)}
        />
      );
    }
    const credits = issuedCreditsByOrigin.get(document.id) || [];
    if (!credits.length) return null;
    const names = credits.map((item) => getLegalDocumentDisplayNumber(item)).join(', ');
    return (
      <CreditLinkGlyph
        kind="origin"
        documentId={document.id}
        title={credits.length === 1 ? `Έχει εκδοθεί πιστωτικό · σύνδεση με ${names}` : `Έχουν εκδοθεί πιστωτικά · σύνδεση με ${names}`}
        active={creditThread?.originId === document.id}
        onHoverChange={(hovering) => setCreditThread(hovering ? { originId: document.id, creditIds: credits.map((item) => item.id) } : null)}
      />
    );
  };

  const renderActions = (record: LegalArchiveRecord, compact = false) => {
    const icon = (node: React.ReactNode, label: string) => compact ? node : <>{node} {label}</>;
    if (record.source === 'legal') {
      const document = record.document as LegalDocument;
      const printTitle = isOfficialLegalDocumentPrint(document, record.lines as LegalDocumentLine[]) ? 'Νόμιμη εκτύπωση MARK/QR' : 'Πρόχειρη εκτύπωση';
      return (
        <div className={`flex justify-end ${compact ? 'flex-nowrap gap-0.5' : 'flex-wrap gap-2'}`} onClick={(event) => event.stopPropagation()}>
          <ArchiveActionButton compact={compact} tone="print" title={printTitle} onClick={() => props.onPrintLegal(document)} disabled={!canPrintLegalDocument(document, record.lines as LegalDocumentLine[])}>
            {icon(<Printer size={14} />, 'Εκτύπωση')}
          </ArchiveActionButton>
          {isLegalDocumentEditable(document) && (
            <ArchiveActionButton compact={compact} tone="open" title="Άνοιγμα" onClick={() => props.onOpenLegal(document)}>
              {icon(<Edit3 size={14} />, 'Άνοιγμα')}
            </ArchiveActionButton>
          )}
          {document.status === 'draft' && (
            <ArchiveActionButton compact={compact} tone="submit" title="Υποβολή" onClick={() => props.onSubmitLegal(document)} disabled={props.mutating}>
              {icon(<Send size={14} />, 'Υποβολή')}
            </ArchiveActionButton>
          )}
          {document.status === 'failed' && (
            <ArchiveActionButton compact={compact} tone="retry" title="Επανάληψη" onClick={() => props.onSubmitLegal(document)} disabled={props.mutating}>
              {icon(<RefreshCw size={14} />, 'Επανάληψη')}
            </ArchiveActionButton>
          )}
          {document.status === 'issued' && document.document_kind === 'delivery_note' && document.provider === 'sbz' && (
            <ArchiveActionButton compact={compact} tone="danger" title="Ακύρωση" onClick={() => props.onCancelLegal(document)} disabled={props.mutating}>
              {icon(<Ban size={14} />, 'Ακύρωση')}
            </ArchiveActionButton>
          )}
          {document.status === 'issued' && document.aade_mark && ['delivery_note', 'invoice_delivery'].includes(document.document_kind) && (
            <ArchiveActionButton compact={compact} tone="check" title="Κατάσταση διακίνησης (myDATA)" onClick={() => setDeliveryStatusDocument(document as LegalDocument)} disabled={props.mutating}>
              {icon(<Truck size={14} />, 'Διακίνηση')}
            </ArchiveActionButton>
          )}
          {creditEligibleIds.has(document.id) && (
            <ArchiveActionButton compact={compact} tone="credit" title="Έκδοση πιστωτικού" onClick={() => props.onCreditLegal?.(document)} disabled={props.mutating}>
              {icon(<FileText size={14} />, 'Πιστωτικό')}
            </ArchiveActionButton>
          )}
          {['sending', 'unknown'].includes(document.provider_state) && (
            <ArchiveActionButton compact={compact} tone="check" title="Έλεγχος έκδοσης" onClick={() => props.onReconcileLegal?.(document)} disabled={props.mutating}>
              {icon(<RefreshCw size={14} />, 'Έλεγχος')}
            </ArchiveActionButton>
          )}
          {document.status === 'issued' && document.provider === 'sbz' && !['sending','unknown','accepted'].includes(document.provider_attachment_state) && (
            <label
              title="Επισύναψη PDF / JPG"
              className={`inline-flex cursor-pointer items-center justify-center font-semibold text-slate-700 transition-colors focus-within:ring-2 focus-within:ring-laurel-500/40 hover:bg-slate-100 hover:text-slate-900 ${
                compact ? 'h-11 w-11 rounded-lg lg:h-8 lg:w-8' : 'min-h-11 gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-sm sm:min-h-9'
              }`}
            >
              <Paperclip size={14} />
              {!compact && 'Επισύναψη'}
              <input type="file" accept="application/pdf,image/jpeg" className="sr-only" onChange={e=>{const file=e.target.files?.[0];if(file)props.onAttachLegal?.(document,file);e.target.value='';}} />
            </label>
          )}
          {!props.readOnlyMaintenance && !document.aa && ['draft','failed'].includes(document.status) && (
            <ArchiveActionButton compact={compact} tone="danger" title="Διαγραφή" onClick={() => props.onDeleteLegal(document)} disabled={props.mutating}>
              {icon(<Trash2 size={14} />, 'Διαγραφή')}
            </ArchiveActionButton>
          )}
        </div>
      );
    }

    const document = record.document as ProformaDocument;
    return (
      <div className={`flex justify-end ${compact ? 'flex-nowrap gap-0.5' : 'flex-wrap gap-2'}`} onClick={(event) => event.stopPropagation()}>
        <ArchiveActionButton compact={compact} tone="open" title="Άνοιγμα" onClick={() => props.onEditProforma(document)} disabled={document.status === 'void'}>
          {icon(<Edit3 size={14} />, 'Άνοιγμα')}
        </ArchiveActionButton>
        <ArchiveActionButton compact={compact} tone="print" title="Εκτύπωση" onClick={() => props.onPrintProforma(document)} disabled={!canPrintProforma(document)}>
          {icon(<Printer size={14} />, 'Εκτύπωση')}
        </ArchiveActionButton>
        <ArchiveActionButton compact={compact} tone="convert" title="Μετατροπή" onClick={() => props.onConvertProforma(document)} disabled={document.status !== 'draft' || props.mutating}>
          {icon(<Copy size={14} />, 'Μετατροπή')}
        </ArchiveActionButton>
        <ArchiveActionButton compact={compact} tone="danger" title="Ακύρωση" onClick={() => props.onVoidProforma(document)} disabled={document.status !== 'draft'}>
          {icon(<Ban size={14} />, 'Ακύρωση')}
        </ArchiveActionButton>
        <ArchiveActionButton compact={compact} tone="danger" title="Διαγραφή" onClick={() => props.onDeleteProforma(document)} disabled={props.readOnlyMaintenance || props.mutating}>
          {icon(<Trash2 size={14} />, 'Διαγραφή')}
        </ArchiveActionButton>
      </div>
    );
  };

  const renderDetails = (record: LegalArchiveRecord) => {
    const customerOrders = record.customerOrders;
    const isOperationalDeliveryNote = record.matchState === 'operational';
    const externalSource = record.source === 'proforma'
      ? 'proforma'
      : ((record.document as LegalDocument).external_source || 'ilios');
    const documentNotes = record.source === 'legal'
      ? (record.document as LegalDocument).local_notes
      : (record.document as ProformaDocument).notes;

    const partyLinked = isOperationalDeliveryNote ? !!record.sellerMatch.seller : !!record.customerMatch.customer;
    const orderLinked = !!record.linkedOrder;
    const activeLinkTab = linkTabs[record.key] || (partyLinked ? 'order' : 'party');
    const partyTabLabel = isOperationalDeliveryNote ? 'Πλασιέ' : 'Πελάτης';
    const orderTabLabel = isOperationalDeliveryNote ? 'Διακίνηση' : 'Παραγγελία';

    return (
      <div className="border-l-2 border-laurel-500 bg-white px-4 py-5 sm:px-6">
      <div className="max-w-5xl space-y-5">
        {props.readOnlyMaintenance && record.source === 'legal' && <p className="text-sm font-semibold text-slate-700">Περιβάλλον παραστατικού: {(record.document as LegalDocument).environment === 'prod' ? 'Παραγωγή' : (record.document as LegalDocument).environment === 'dev' ? 'Δοκιμές' : 'Άγνωστο · χρειάζεται επιβεβαίωση'}</p>}

        <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h3 className={`font-display text-lg font-bold ${getDocumentPresentation(record).credit ? 'text-red-700' : 'text-slate-900'}`}>
              {getDocumentPresentation(record).label} <span className="whitespace-nowrap font-mono">{getLegalDocumentDisplayNumber(record.document)}</span>
            </h3>
            <div className="mt-2 text-sm font-semibold text-slate-900">{record.document.counterpart?.name || 'Άγνωστος αντισυμβαλλόμενος'}</div>
            <div className="mt-0.5 text-sm text-slate-600">
              ΑΦΜ <span className="font-mono">{record.document.counterpart?.vat_number || '—'}</span>
              {' · '}
              {[record.document.counterpart?.address?.street, record.document.counterpart?.address?.number]
                .filter(Boolean).join(' ') || 'Χωρίς οδό'}
              {' · '}
              {[record.document.counterpart?.address?.postal_code, record.document.counterpart?.address?.city]
                .filter(Boolean).join(' ') || 'χωρίς πόλη'}
              {' · '}
              {formatCountryDisplayName(record.document.counterpart?.country)} / υποκ. {formatNumber(record.document.counterpart?.branch ?? 0)}
            </div>
          </div>
          <dl className="grid shrink-0 grid-cols-[auto_auto] gap-x-4 gap-y-1 self-start text-sm">
            <dt className="text-slate-500">Ημερομηνία</dt>
            <dd className="text-right tabular-nums text-slate-900">{formatDate(record.document.issue_date)}</dd>
            {record.source === 'legal' && (record.document as LegalDocument).aade_mark ? (
              <>
                <dt className="text-slate-500">MARK</dt>
                <dd className="break-all text-right font-mono text-slate-900">{(record.document as LegalDocument).aade_mark}</dd>
              </>
            ) : null}
            <dt className="text-slate-500">Πηγή</dt>
            <dd className="text-right text-slate-900">{externalSourcePresentation[externalSource]}</dd>
          </dl>
        </header>

        <section>
          <div className="hidden grid-cols-[minmax(0,1fr)_72px_104px_112px] gap-3 border-b border-slate-200 pb-2 text-xs font-semibold text-slate-500 md:grid">
            <span>Γραμμές και προϊόντα ({formatNumber(record.lines.length)})</span>
            <span className="text-right">Ποσ.</span>
            <span className="text-right">Καθαρή</span>
            <span className="text-right">Σύνολο</span>
          </div>
          <h4 className="border-b border-slate-200 pb-2 text-xs font-semibold text-slate-500 md:hidden">Γραμμές και προϊόντα ({formatNumber(record.lines.length)})</h4>
          <div className="divide-y divide-slate-100">
            {record.lineMatches.length === 0 ? (
              <div className="py-6 text-center text-sm text-slate-500">Δεν υπάρχουν αποθηκευμένες γραμμές.</div>
            ) : record.lineMatches.map((match) => (
              <div key={match.line.id} className="space-y-2.5 py-3">
                <div className="grid grid-cols-3 items-start gap-x-3 gap-y-2 md:grid-cols-[minmax(0,1fr)_72px_104px_112px]">
                  <div className="col-span-3 min-w-0 md:col-span-1">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs">
                      <span className="font-mono font-semibold text-slate-900">
                        {match.rawItemCode || 'χωρίς κωδικό είδους'}
                      </span>
                      {match.product || match.method === 'legal_service' ? (
                        <span className="inline-flex min-w-0 items-center gap-1 font-medium text-slate-600">
                          <ChevronRight size={12} />
                          <span className="font-mono">{match.masterSku}{match.variantSuffix || ''}</span>
                          <span className="truncate font-sans text-slate-500">
                            ({match.method === 'legal_service' ? 'χρέωση παραστατικού' : match.method === 'alias' ? 'κανόνας' : match.method === 'order' ? 'παραγγελία' : 'κατάλογος'})
                          </span>
                        </span>
                      ) : isOperationalDeliveryNote ? (
                        <span className="text-slate-500">
                          Κατηγορία διακίνησης
                        </span>
                      ) : (
                        <span className="font-semibold text-red-700">
                          Χρειάζεται αντιστοίχιση
                        </span>
                      )}
                      {record.source === 'legal' && !isOperationalDeliveryNote && match.product && match.rawItemCode && (
                        <button
                          type="button"
                          onClick={() => setEditingAliases((current) => {
                            const next = new Set(current);
                            if (next.has(match.line.id)) next.delete(match.line.id);
                            else next.add(match.line.id);
                            return next;
                          })}
                          className="inline-flex min-h-10 items-center rounded-lg px-2 font-semibold text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 sm:min-h-6"
                        >
                          {editingAliases.has(match.line.id) ? 'Κλείσιμο' : 'Αλλαγή'}
                        </button>
                      )}
                    </div>
                    <div className="mt-0.5 break-words text-sm text-slate-900" title={match.virtualLabel || match.product?.description || match.line.source_metadata?.item_description || match.line.description}>
                      {match.virtualLabel || match.product?.description || match.line.source_metadata?.item_description || match.line.description}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500">
                      {match.method === 'legal_service' ? 'Χρέωση μόνο για παραστατικά' : match.product?.category || 'Άγνωστη κατηγορία'}
                      {match.line.source_metadata?.line_comments ? ` · ${match.line.source_metadata.line_comments}` : ''}
                    </div>
                  </div>
                  <div className="text-sm tabular-nums md:text-right">
                    <div className="text-xs text-slate-500 md:hidden">Ποσ.</div>
                    <div className="text-slate-900">{formatNumber(match.line.quantity)}</div>
                    <div className="text-xs text-slate-500">Μ.Μ. {formatNumber(match.line.measurement_unit || 1)}</div>
                  </div>
                  <div className="text-right text-sm tabular-nums">
                    <div className="text-xs text-slate-500 md:hidden">Καθαρή</div>
                    <div className="text-slate-700">{money(match.line.net_value)}</div>
                  </div>
                  <div className="text-right text-sm tabular-nums">
                    <div className="text-xs text-slate-500 md:hidden">Σύνολο</div>
                    <div className="font-semibold text-slate-900">{money(match.line.gross_value)}</div>
                  </div>
                </div>
                {record.source === 'legal'
                  && !isOperationalDeliveryNote
                  && match.method !== 'legal_service'
                  && (!match.product || editingAliases.has(match.line.id))
                  && (
                  <AliasEditor
                    record={record}
                    match={match}
                    products={props.products}
                    busy={props.mutating}
                    onSave={props.onSaveAlias}
                    onDelete={props.onDeleteAlias}
                  />
                )}
              </div>
            ))}
          </div>
          <dl className="ml-auto grid max-w-72 grid-cols-[1fr_auto] gap-x-6 gap-y-1 border-t border-slate-200 pt-3 text-sm tabular-nums">
            <dt className="text-slate-500">Καθαρή αξία</dt>
            <dd className="text-right text-slate-900">{money(record.document.totals.net)}</dd>
            <dt className="text-slate-500">ΦΠΑ</dt>
            <dd className="text-right text-slate-900">{money(record.document.totals.vat)}</dd>
            <dt className="font-semibold text-slate-900">Σύνολο</dt>
            <dd className="text-right text-base font-semibold text-slate-900">{money(record.document.totals.gross)}</dd>
          </dl>
        </section>

        {documentNotes && (
          <p className="text-sm text-slate-700">
            <span className="font-semibold text-slate-900">Σημειώσεις:</span> {documentNotes}
          </p>
        )}

        {record.deliveryNoteCandidate && !record.linkedDeliveryNote && (
          <section className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-amber-900">
                  <AlertTriangle size={16} aria-hidden />
                  <h3 className="text-sm font-semibold">Πιθανό σχετικό Δελτίο Αποστολής</h3>
                </div>
                <div className="mt-1 text-sm font-semibold text-slate-900">
                  {getLegalDocumentDisplayNumber(record.deliveryNoteCandidate.document)} — {formatCount(record.deliveryNoteCandidate.uniqueItemCount, 'κωδικός', 'κωδικοί')}, {formatCount(record.deliveryNoteCandidate.totalQuantity, 'τεμάχιο', 'τεμάχια')}
                </div>
                <p className="mt-1 text-xs leading-5 text-amber-950">
                  Βρέθηκε ένα μόνο Δελτίο Αποστολής με ακριβώς ίδιο ΑΦΜ και ημερομηνία. Η σύνδεση απαιτεί επιβεβαίωση και δεν αλλάζει το επίσημο τιμολόγιο ή το XML της ΑΑΔΕ.
                </p>
              </div>
              <ArchiveActionButton
                tone="submit"
                disabled={props.mutating}
                onClick={() => props.onLinkDeliveryNote(record, record.deliveryNoteCandidate!.document.id)}
              >
                <Link2 size={14} /> Επιβεβαίωση σύνδεσης
              </ArchiveActionButton>
            </div>
          </section>
        )}

        {record.linkedDeliveryNote && (
          <section className="border-t border-slate-200 pt-4">
            <div className="flex flex-col gap-3 pb-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex items-center gap-2 text-slate-900">
                  <Truck size={16} className="text-slate-400" aria-hidden />
                  <h3 className="text-sm font-semibold">Προϊόντα από συνδεδεμένο Δελτίο Αποστολής</h3>
                </div>
                <div className="mt-0.5 text-xs text-slate-500">
                  {getLegalDocumentDisplayNumber(record.linkedDeliveryNote.document)} · {formatCount(record.linkedDeliveryNote.uniqueItemCount, 'κωδικός', 'κωδικοί')} · {formatCount(record.linkedDeliveryNote.totalQuantity, 'τεμάχιο', 'τεμάχια')}
                </div>
              </div>
              <ArchiveActionButton
                disabled={props.mutating}
                onClick={() => props.onLinkDeliveryNote(record, null)}
              >
                <Undo2 size={14} /> Αφαίρεση σύνδεσης
              </ArchiveActionButton>
            </div>
            <div className="divide-y divide-slate-100 border-y border-slate-200">
              {record.linkedDeliveryNote.lineMatches.map((match) => (
                <div key={match.line.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2">
                  <div className="min-w-0">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="shrink-0 font-mono text-xs font-semibold text-slate-900">
                        {match.rawItemCode || match.masterSku || 'χωρίς κωδικό'}
                      </span>
                      <span className="truncate text-sm text-slate-700" title={match.line.source_metadata?.item_description || match.line.description}>
                        {match.line.source_metadata?.item_description || match.line.description}
                      </span>
                    </div>
                  </div>
                  <div className="whitespace-nowrap text-sm font-medium tabular-nums text-slate-900">
                    {formatNumber(Number(match.line.quantity || 0))} τεμ.
                  </div>
                </div>
              ))}
            </div>
            <div className="pt-2 text-xs leading-5 text-slate-500">
              Οι κωδικοί και οι ποσότητες προέρχονται από το συνδεδεμένο Δελτίο Αποστολής. Η αξία του τιμολογίου παραμένει η επίσημη συγκεντρωτική αξία της ΑΑΔΕ και δεν κατανέμεται τεχνητά ανά προϊόν.
            </div>
          </section>
        )}

        <section className="border-t border-slate-200 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <SegmentedControl<'party' | 'order'>
              label="Συνδέσεις παραστατικού"
              value={activeLinkTab}
              onChange={(tab) => setLinkTabs((current) => ({ ...current, [record.key]: tab }))}
              options={[
                { value: 'party', label: partyTabLabel, icon: isOperationalDeliveryNote ? UserCheck : Users },
                { value: 'order', label: orderTabLabel, icon: isOperationalDeliveryNote ? Truck : Link2 },
              ]}
            />
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
              {([
                [partyTabLabel, partyLinked],
                [orderTabLabel, isOperationalDeliveryNote ? true : orderLinked],
              ] as const).map(([label, done]) => (
                <span key={label} className={`inline-flex items-center gap-1 ${done ? '' : 'font-semibold text-amber-700'}`}>
                  {done ? <Check size={13} className="text-emerald-700" aria-hidden /> : <AlertTriangle size={13} aria-hidden />}
                  {label}: {done ? 'Συνδεδεμένο' : 'Εκκρεμεί'}
                </span>
              ))}
            </div>
          </div>

          <div className="pt-4">
            {activeLinkTab === 'party' ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm text-slate-600">
                    {isOperationalDeliveryNote ? 'Σύνδεση του Δελτίου Αποστολής με Πλασιέ.' : 'Συνδέστε τον αντισυμβαλλόμενο με πελάτη του ERP.'}
                  </div>
                  {renderMatchBadge(record)}
                </div>
                {isOperationalDeliveryNote ? (
                  <>
                    <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                      <select
                        value={record.sellerMatch.seller?.id || ''}
                        onChange={(event) => props.onLinkSeller(record, event.target.value || null)}
                        disabled={props.mutating}
                        aria-label="Πλασιέ"
                        className={inputBaseClass}
                      >
                        <option value="">Δεν έχει συνδεθεί με Πλασιέ</option>
                        {props.sellers.map((seller) => (
                          <option key={seller.id} value={seller.id}>{seller.full_name}</option>
                        ))}
                      </select>
                      <span className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                        <UserCheck size={14} />
                        {record.sellerMatch.method === 'manual'
                          ? 'Επιβεβαιωμένη σύνδεση'
                          : record.sellerMatch.method === 'name'
                            ? 'Ακριβής συμφωνία ονόματος'
                            : record.sellerMatch.state === 'suggested'
                              ? 'Υπάρχει πρόταση'
                              : 'Χωρίς Πλασιέ'}
                      </span>
                    </div>
                    {!record.sellerMatch.seller && record.sellerMatch.candidates.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {record.sellerMatch.candidates.slice(0, 3).map((seller) => (
                          <button
                            key={seller.id}
                            type="button"
                            onClick={() => props.onLinkSeller(record, seller.id)}
                            disabled={props.mutating}
                            className="min-h-11 rounded-xl border border-slate-200 bg-white px-3 text-left text-sm font-semibold text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 disabled:opacity-50 sm:min-h-10"
                          >
                            Σύνδεση με {seller.full_name}
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                      <select
                        value={record.customerMatch.customer?.id || ''}
                        onChange={(event) => props.onLinkCustomer(record, event.target.value || null)}
                        disabled={props.mutating}
                        aria-label="Πελάτης"
                        className={inputBaseClass}
                      >
                        <option value="">Δεν έχει αντιστοιχιστεί</option>
                        {props.customers.map((customer) => (
                          <option key={customer.id} value={customer.id}>
                            {customer.full_name} · ΑΦΜ {customer.vat_number || '—'}
                          </option>
                        ))}
                      </select>
                      <span className="inline-flex items-center text-xs text-slate-600">
                        {record.customerMatch.method === 'manual'
                          ? 'Χειροκίνητη σύνδεση'
                          : record.customerMatch.method === 'vat'
                            ? 'Ακριβές ΑΦΜ'
                            : record.customerMatch.method === 'vat_name'
                              ? 'Ακριβές ΑΦΜ και επωνυμία'
                              : record.customerMatch.state === 'ambiguous'
                                ? 'Διπλή εγγραφή ίδιου ΑΦΜ'
                                : 'Χωρίς αντιστοίχιση'}
                      </span>
                    </div>
                    {record.customerMatch.state === 'ambiguous' && record.customerMatch.candidates.length > 0 && (
                      <div className="border-l-2 border-amber-500 pl-3.5">
                        <div className="mb-2 text-sm font-medium text-amber-900">
                          {record.customerMatch.explanation}. Επιλέξτε τη σωστή εγγραφή:
                        </div>
                        <div className="grid gap-2 sm:grid-cols-2">
                          {record.customerMatch.candidates.slice(0, 4).map((customer) => (
                            <button
                              key={customer.id}
                              type="button"
                              onClick={() => props.onLinkCustomer(record, customer.id)}
                              disabled={props.mutating}
                              className={`rounded-xl border p-3 text-left transition-colors disabled:opacity-50 ${choiceClass(record.customerMatch.recommendedCustomer?.id === customer.id)}`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="truncate text-sm font-semibold text-slate-900">{customer.full_name}</span>
                                {record.customerMatch.recommendedCustomer?.id === customer.id && (
                                  <StatusPill tone="brand">Προτεινόμενο</StatusPill>
                                )}
                              </div>
                              <div className="mt-1 text-xs text-slate-500">ΑΦΜ {customer.vat_number || '—'}</div>
                              <div className="mt-2 text-xs font-semibold text-slate-900">Σύνδεση πελάτη</div>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                )}
                <VatRegistryCard
                  vatNumber={record.document.counterpart?.vat_number}
                  country={record.document.counterpart?.country}
                  ready={props.registryLookupReady}
                  customerLinked={!!record.customerMatch.customer}
                  autoLookup={!isOperationalDeliveryNote && !record.customerMatch.customer}
                  onLookup={props.onLookupVat}
                  onLookupOfficial={props.onLookupOfficialVat}
                  onApply={(result) => props.onApplyVat(record, result)}
                />
              </div>
            ) : (
              <div className="space-y-3">
                {isOperationalDeliveryNote ? (
                  <p className="text-sm leading-6 text-slate-700">
                    Πρόκειται για λειτουργικό παραστατικό διακίνησης. Ο αντισυμβαλλόμενος και οι συγκεντρωτικοί κωδικοί ειδών
                    εμφανίζονται για πληροφόρηση, χωρίς να απαιτείται σύνδεση με πελάτη, προϊόν ή παραγγελία και χωρίς να
                    επηρεάζεται η αξιολόγηση των εμπορικών παραστατικών.
                  </p>
                ) : (
                  <>
                    <OrderLinkEditor
                      record={record}
                      orders={customerOrders}
                      busy={props.mutating}
                      onSave={(link) => props.onLinkOrder(record, link)}
                    />
                    <div className="text-xs text-slate-500">
                      {record.linkedOrder
                        ? record.document.order_link_mode === 'partial'
                          ? `${formatNumber(record.document.order_line_allocations?.length || 0)} επιλεγμένες γραμμές συνδέονται με την παραγγελία.`
                          : 'Ολόκληρη η παραγγελία είναι συνδεδεμένη.'
                        : record.autoOrderCandidate
                          ? 'Βρέθηκε μοναδική πλήρης συμφωνία πελάτη, αξίας, κωδικών προϊόντων και ποσοτήτων.'
                          : record.suggestedOrders.length
                            ? `${formatNumber(record.suggestedOrders.length)} παραγγελίες έχουν ίδιο πελάτη και συνολική αξία· απαιτείται επιβεβαίωση.`
                            : 'Δεν βρέθηκε ασφαλής πρόταση. Δεν γίνεται αυθαίρετη αυτόματη αντιστοίχιση.'}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </section>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
          <div className="break-all text-xs text-slate-500">
            {record.source === 'legal' && (record.document as LegalDocument).aade_uid
              ? `UID ${(record.document as LegalDocument).aade_uid}`
              : 'Εσωτερική εγγραφή συστήματος'}
          </div>
          {renderActions(record)}
        </footer>
      </div>
      </div>
    );
  };

  const scopeHelp = filters.scope === 'drafts'
          ? 'Δεν έχουν ΜΑΡΚ: πρόχειρα που δεν στάλθηκαν και αποστολές που απέρριψε ο πάροχος. Ανοίξτε τα για διόρθωση και νέα αποστολή — δεν δημιουργείται διπλό παραστατικό.'
          : filters.scope === 'proforma'
            ? 'Εμπορικά έγγραφα χωρίς MARK, χωριστά από τα φορολογικά παραστατικά.'
            : 'Εκδοθέντα, υποβληθέντα ή ακυρωμένα. Πρόχειρα και απορριφθέντα χωρίς ΜΑΡΚ είναι στα «Πρόχειρα».';

  return (
    <div className="space-y-3">
      <div className="@container/bar"><div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 max-w-full items-center gap-1">
        <SegmentedControl<LegalArchiveFilterState['scope']>
          label="Ενότητα αρχείου"
          className="min-w-0 !shrink max-sm:[&>button]:h-11"
          value={filters.scope}
          onChange={(scope) => setFilters((current) => ({
            ...current,
            scope,
            status: 'all',
            documentKind: 'all',
            externalSource: 'all',
          }))}
          options={[
            { value: 'legal', label: 'Παραστατικά', count: sourceCounts.legal },
            { value: 'drafts', label: 'Πρόχειρα & προς διόρθωση', count: sourceCounts.drafts },
            { value: 'proforma', label: 'Προτιμολόγια', count: sourceCounts.proforma },
          ]}
        />
          <IconButton
            size="sm"
            icon={Info}
            label="Τι περιλαμβάνει η ενότητα"
            title={scopeHelp}
            aria-expanded={scopeHelpOpen}
            onClick={() => setScopeHelpOpen((current) => !current)}
            className="max-sm:h-11 max-sm:w-11"
          />
        </div>
        <div className="flex gap-2 max-sm:w-full">
          <Button
            icon={ScanLine}
            onClick={() => setScannerOpen(true)}
            aria-label="Σάρωση QR διακίνησης"
            title="Σάρωση QR διακίνησης: σκανάρετε το QR «Διακίνηση» ενός δελτίου, δικού σας για έναρξη/παράδοση, προμηθευτή για παραλαβή"
            className="px-2.5 max-sm:h-11 max-sm:w-11 max-sm:px-0 @min-[70rem]/bar:px-4"
          >
            <span className="hidden @min-[70rem]/bar:inline">Σάρωση QR</span>
          </Button>
          <Button
            icon={FileChartColumn}
            onClick={() => setReportKeys([])}
            aria-label="Οικονομική αναφορά"
            title="Οικονομική αναφορά"
            className="px-2.5 max-sm:h-11 max-sm:w-11 max-sm:px-0 @min-[70rem]/bar:px-4"
          >
            <span className="hidden @min-[70rem]/bar:inline">Οικονομική αναφορά</span>
          </Button>
          <Button variant="primary" icon={Plus} onClick={props.onCreate} className="max-sm:h-11 max-sm:flex-1">Νέο παραστατικό</Button>
        </div>
      </div></div>
      {scopeHelpOpen && <p className="text-sm text-slate-600">{scopeHelp}</p>}

      <div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto] lg:grid-cols-[minmax(0,1fr)_auto_auto_auto]">
            <SearchField skuAware="names"
              label="Αναζήτηση στο αρχείο"
              value={filters.query}
              onChange={(query) => setFilters((current) => ({ ...current, query }))}
              placeholder="Αναζήτηση σε πελάτη, ΑΦΜ, MARK, αριθμό, κωδικό ή προϊόν…"
              className="col-span-2 max-sm:h-11 sm:col-span-3 lg:col-span-1 max-sm:[&_input]:text-base"
            />
            <select
              aria-label="Περίοδος"
              value={filters.datePreset}
              onChange={(event) => setFilters((current) => ({
                ...current,
                datePreset: event.target.value as LegalArchiveFilterState['datePreset'],
              }))}
              className={`${FILTER_INPUT} max-sm:col-span-2 lg:w-48`}
            >
              <option value="all">Όλες οι ημερομηνίες</option>
              <option value="today">Σήμερα</option>
              <option value="current_month">Τρέχων μήνας</option>
              <option value="previous_month">Προηγούμενος μήνας</option>
              <option value="last_3_months">Τελευταίοι 3 μήνες</option>
              <option value="last_6_months">Τελευταίοι 6 μήνες</option>
              <option value="last_12_months">Τελευταίοι 12 μήνες</option>
              <option value="specific_month">Συγκεκριμένος μήνας</option>
              <option value="custom">Προσαρμοσμένο εύρος</option>
            </select>
            <Button
              icon={PackageSearch}
              onClick={() => setSkuSearchOpen((current) => !current)}
              aria-expanded={skuSearchOpen}
              aria-controls="issued-sku-search"
              title="Αναζήτηση SKU σε παραστατικά: σε ποιον εκδόθηκε, πότε και σε ποια τιμή"
              className={`max-sm:h-11 ${skuSearchOpen ? 'border-laurel-500 bg-laurel-50' : ''}`}
            >
              Αναζήτηση SKU
            </Button>
            <Button
              icon={SlidersHorizontal}
              onClick={() => setAdvancedOpen((current) => !current)}
              aria-expanded={advancedOpen}
              aria-controls="legal-archive-advanced-filters"
              className="max-sm:h-11"
            >
              Φίλτρα
              {activeFilterCount > 0 && <span className="rounded-md bg-laurel-100 px-1.5 text-xs font-semibold tabular-nums text-laurel-700">{formatNumber(activeFilterCount)}</span>}
              {advancedOpen ? <ChevronUp size={15} aria-hidden /> : <ChevronDown size={15} aria-hidden />}
            </Button>
          </div>

          {filters.datePreset === 'specific_month' && (
            <div className="mt-2 max-w-xs">
              <input
                type="month"
                aria-label="Μήνας"
                value={filters.month}
                onChange={(event) => setFilters((current) => ({ ...current, month: event.target.value }))}
                className={FILTER_INPUT}
              />
            </div>
          )}
          {filters.datePreset === 'custom' && (
            <div className="mt-2 grid max-w-xl grid-cols-2 gap-2">
              <input
                type="date"
                aria-label="Από"
                value={filters.dateFrom}
                onChange={(event) => setFilters((current) => ({ ...current, dateFrom: event.target.value }))}
                className={FILTER_INPUT}
              />
              <input
                type="date"
                aria-label="Έως"
                value={filters.dateTo}
                onChange={(event) => setFilters((current) => ({ ...current, dateTo: event.target.value }))}
                className={FILTER_INPUT}
              />
            </div>
          )}

          {advancedOpen && (
            <div id="legal-archive-advanced-filters" className="mt-2 grid gap-2 rounded-xl bg-slate-100 p-3 sm:grid-cols-2 lg:grid-cols-4">
              <label>
                <span className="sr-only">Πελάτης με όνομα ή ΑΦΜ</span>
                <input
                  list="legal-archive-customer-options"
                  value={filters.customerQuery}
                  onChange={(event) => {
                    const value = event.target.value;
                    const exactCustomer = props.customers.find((customer) =>
                      customerOptionLabel(customer).toLocaleLowerCase('el-GR') === value.toLocaleLowerCase('el-GR')
                    );
                    setFilters((current) => ({
                      ...current,
                      customerId: exactCustomer?.id || '',
                      customerQuery: value,
                    }));
                  }}
                  placeholder="Πελάτης ή ΑΦΜ"
                  className={FILTER_INPUT}
                />
                <datalist id="legal-archive-customer-options">
                  {props.customers.map((customer) => (
                    <option key={customer.id} value={customerOptionLabel(customer)} />
                  ))}
                </datalist>
              </label>
              <select aria-label="Τύπος" value={filters.documentKind} onChange={(event) => setFilters((current) => ({ ...current, documentKind: event.target.value as LegalArchiveFilterState['documentKind'] }))} className={FILTER_INPUT}>
                <option value="all">Όλοι οι τύποι</option>
                <option value="invoice">Τιμολόγια</option>
                <option value="credit">Πιστωτικά</option>
                <option value="delivery_note">Δελτία αποστολής</option>
                <option value="invoice_delivery">Τιμολόγια-ΔΑ</option>
                <option value="proforma">Προτιμολόγια</option>
              </select>
              <select aria-label="Κατάσταση" value={filters.status} onChange={(event) => setFilters((current) => ({ ...current, status: event.target.value as LegalArchiveFilterState['status'] }))} className={FILTER_INPUT}>
                <option value="all">Όλες οι καταστάσεις</option>
                {filters.scope === 'drafts' && <option value="draft">Πρόχειρα</option>}
                {filters.scope === 'drafts' && <option value="failed">Απορρίφθηκαν · προς διόρθωση</option>}
                <option value="submitted">Υποβληθέντα</option>
                <option value="issued">Εκδοθέντα</option>
                <option value="failed">Αποτυχημένα</option>
                <option value="cancelled">Ακυρωμένα στην ΑΑΔΕ</option>
                <option value="converted">Μετατραπέντα</option>
                <option value="void">Ακυρωμένα προτιμολόγια</option>
              </select>
              <select aria-label="Πηγή" value={filters.externalSource} onChange={(event) => setFilters((current) => ({ ...current, externalSource: event.target.value as LegalArchiveFilterState['externalSource'] }))} className={FILTER_INPUT}>
                <option value="all">Όλες οι πηγές</option>
                <option value="aade_sync">Συγχρονισμός ΑΑΔΕ</option>
                <option value="ilios">Έκδοση Ilios</option>
                <option value="proforma">Προτιμολόγια</option>
              </select>
              <select aria-label="Αντιστοίχιση" value={filters.matchState} onChange={(event) => setFilters((current) => ({ ...current, matchState: event.target.value as LegalArchiveFilterState['matchState'] }))} className={FILTER_INPUT}>
                <option value="all">Όλες οι αντιστοιχίσεις</option>
                <option value="matched">Πλήρως αντιστοιχισμένα</option>
                <option value="partial">Μερικώς αντιστοιχισμένα</option>
                <option value="ambiguous">Διπλές εγγραφές ίδιου ΑΦΜ</option>
                <option value="unmatched">Χωρίς αντιστοίχιση</option>
                <option value="operational">Λειτουργικά παραστατικά</option>
              </select>
              <select aria-label="Προϊόν" value={filters.productSku} onChange={(event) => setFilters((current) => ({ ...current, productSku: event.target.value }))} className={FILTER_INPUT}>
                <option value="">Όλα τα προϊόντα</option>
                {props.products.map((product) => <option key={product.sku} value={product.sku}>{product.sku} · {product.description || product.category}</option>)}
              </select>
              <select aria-label="Ταξινόμηση" value={filters.sort} onChange={(event) => setFilters((current) => ({ ...current, sort: event.target.value as LegalArchiveFilterState['sort'] }))} className={FILTER_INPUT}>
                <option value="date_desc">Νεότερα πρώτα</option>
                <option value="date_asc">Παλαιότερα πρώτα</option>
                <option value="gross_desc">Μεγαλύτερη αξία</option>
                <option value="gross_asc">Μικρότερη αξία</option>
                <option value="customer_asc">Πελάτης Α-Ω</option>
              </select>
              <Button variant="quiet" icon={RotateCcw} onClick={resetFilters} className="max-sm:h-11">Καθαρισμός</Button>
            </div>
          )}
          {activeFilterChips.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-2" role="group" aria-label="Ενεργά φίλτρα">
              <span className="text-xs text-slate-500">Ενεργά φίλτρα</span>
              {activeFilterChips.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  onClick={() => setFilters((current) => ({ ...current, ...chip.clear }))}
                  className="inline-flex min-h-10 items-center gap-1 rounded-full border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition-colors hover:border-slate-300 hover:text-slate-900 sm:min-h-7"
                  aria-label={`Αφαίρεση φίλτρου ${chip.label}`}
                >
                  {chip.label} <X size={12} />
                </button>
              ))}
              <Button variant="quiet" size="sm" icon={X} onClick={resetFilters} className="max-sm:h-10">Καθαρισμός φίλτρων</Button>
            </div>
          )}
      </div>

      <IssuedSkuSearch open={skuSearchOpen} onClose={() => setSkuSearchOpen(false)} records={props.records} loading={props.loading} renderDetails={renderDetails} />

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        {props.loading ? (
          <div className="flex min-h-64 items-center justify-center text-slate-500"><Spinner size={28} /></div>
        ) : pageRecords.length === 0 ? (
          <EmptyState
            variant="plain"
            icon={PackageSearch}
            title={filters.scope === 'drafts' ? 'Δεν υπάρχουν πρόχειρα παραστατικά' : filters.scope === 'proforma' ? 'Δεν βρέθηκαν προτιμολόγια' : 'Δεν βρέθηκαν παραστατικά'}
            hint={filters.scope === 'drafts' && activeFilterCount === 0
              ? 'Όταν αποθηκεύετε ένα πρόχειρο από τη Δημιουργία, θα εμφανίζεται αποκλειστικά εδώ.'
              : 'Δοκιμάστε διαφορετικά φίλτρα ή καθαρίστε την αναζήτηση.'}
            action={<Button onClick={resetFilters}>Καθαρισμός</Button>}
          />
        ) : (
          <>
            <dl aria-label="Σύνολα αρχείου" className="flex flex-wrap items-baseline gap-x-5 gap-y-1.5 border-b sm:gap-x-7 border-slate-200 px-4 py-3 text-sm">
              <div className="flex items-baseline gap-2 max-sm:w-full max-sm:justify-between"><dt className="text-slate-500">Σύνολο</dt><dd className="text-lg font-semibold tabular-nums text-slate-900">{money(stats.gross)}</dd></div>
              <div className="flex items-baseline gap-2"><dt className="text-slate-500">Καθαρή αξία</dt><dd className="font-medium tabular-nums text-slate-900">{money(stats.net)}</dd></div>
              <div className="flex items-baseline gap-2"><dt className="text-slate-500">ΦΠΑ</dt><dd className="font-medium tabular-nums text-slate-900">{money(stats.vat)}</dd></div>
              {stats.reviewable > 0 && (
                <div className="flex items-baseline gap-2 sm:ml-auto" title={`Συνδεδεμένα με πελάτη και προϊόντα${stats.operational ? `. ${formatNumber(stats.operational)} λειτουργικά μένουν εκτός` : ''}`}>
                  <dt className="text-slate-500">Αντιστοιχισμένα</dt>
                  <dd className={`font-medium tabular-nums ${stats.needsReview ? 'text-amber-800' : 'text-slate-900'}`}>{formatNumber(stats.matched)} από {formatNumber(stats.reviewable)}</dd>
                </div>
              )}
            </dl>
            <div ref={listFrameRef} className="relative @container/ledger">
              <svg className="pointer-events-none absolute inset-0 z-20 h-full w-full overflow-visible" aria-hidden="true">
                {threadPaths.map((d, index) => (
                  <g key={`${creditThread?.originId || 'thread'}-${index}`}>
                    <path d={d} fill="none" stroke="var(--color-gold-300)" strokeWidth="7" strokeLinecap="round" opacity="0.18" />
                    <path d={d} fill="none" stroke="var(--color-gold-600)" strokeWidth="1.25" strokeLinecap="round" opacity="0.7" />
                  </g>
                ))}
              </svg>
            <div className="hidden overflow-x-auto lg:block">
              <table className="min-w-full text-sm">
                <thead className={TABLE_HEAD}>
                  <tr className="bg-slate-50">
                    <th className="w-8 py-2.5 pl-4 pr-1">
                      <SelectionCheckbox
                        checked={allFilteredSelected}
                        indeterminate={filteredSelectedCount > 0 && !allFilteredSelected}
                        label={`Επιλογή όλων των ${formatNumber(filtered.length)} εγγραφών`}
                        onChange={toggleAllFiltered}
                      />
                    </th>
                    <th className="w-9 py-2.5 pl-1"><span className="sr-only">Λεπτομέρειες</span></th>
                    <th className="px-1.5 py-2.5 font-semibold">Αριθμός</th>
                    <th className="px-1.5 py-2.5 font-semibold">Τύπος</th>
                    <th className="px-1.5 py-2.5 font-semibold">Ημερομηνία</th>
                    <th className="px-1.5 py-2.5 font-semibold">Πελάτης</th>
                    <th className="hidden px-2 py-2.5 text-right font-semibold @min-[70rem]/ledger:table-cell">Καθαρή αξία</th>
                    <th className="hidden px-2 py-2.5 text-right font-semibold @min-[70rem]/ledger:table-cell">ΦΠΑ</th>
                    <th className="px-1.5 py-2.5 text-right font-semibold">Σύνολο</th>
                    <th className="px-1.5 py-2.5 font-semibold">Κατάσταση</th>
                    <th className="sticky right-0 bg-inherit py-2.5 pl-2 pr-3 text-right font-semibold">Ενέργειες</th>
                  </tr>
                </thead>
                <tbody>
                  {pageRecords.map((record, index) => {
                    const start = monthStart(index);
                    const document = record.document;
                    const open = expanded.has(record.key);
                    const legalDocument = record.source === 'legal' ? document as LegalDocument : null;
                    const selected = selectedKeys.has(record.key);
                    return (
                      <React.Fragment key={record.key}>
                        {start && (
                          <tr className="border-b border-slate-200 bg-slate-50 text-slate-900">
                            <th scope="rowgroup" colSpan={6} className="py-2 pl-4 text-left text-sm font-semibold">{monthLabel(start.month)} <span className="ml-1 font-normal text-slate-500">{formatNumber(start.stats?.count || 0)}</span></th>
                            <td className={`hidden whitespace-nowrap px-2 text-slate-600 @min-[70rem]/ledger:table-cell ${TABLE_NUMBER}`}>{money(start.stats?.net || 0)}</td>
                            <td className={`hidden whitespace-nowrap px-2 text-slate-600 @min-[70rem]/ledger:table-cell ${TABLE_NUMBER}`}>{money(start.stats?.vat || 0)}</td>
                            <td className={`whitespace-nowrap px-1.5 font-semibold ${TABLE_NUMBER}`}>{money(start.stats?.gross || 0)}</td>
                            <td colSpan={2} />
                          </tr>
                        )}
                        <tr onClick={(event) => { if (!(event.target as HTMLElement).closest('button, input, label, a') && !window.getSelection()?.toString()) toggleExpanded(record.key); }} className={`cursor-pointer ${TABLE_ROW} ${selected ? 'bg-laurel-50' : open ? 'bg-slate-50' : 'bg-white'}`}>
                          <td className="py-2 pl-4 pr-1">
                            <SelectionCheckbox
                              checked={selected}
                              label={`Επιλογή ${getLegalDocumentDisplayNumber(document)}`}
                              onChange={() => toggleSelected(record.key)}
                            />
                          </td>
                          <td className="py-2 pl-1">
                            <IconButton
                              size="sm"
                              icon={open ? ChevronUp : ChevronDown}
                              label={`${open ? 'Σύμπτυξη' : 'Ανάπτυξη'} ${getLegalDocumentDisplayNumber(document)}`}
                              aria-expanded={open}
                              onClick={() => toggleExpanded(record.key)}
                            />
                          </td>
                          <td className="px-1.5 py-1.5">
                            <div className="whitespace-nowrap font-mono text-sm font-semibold text-slate-900">{getLegalDocumentDisplayNumber(document)}</div>
                            {legalDocument?.aade_mark && (
                              <div className="whitespace-nowrap font-mono text-[11px] text-slate-500" title={`MARK ${legalDocument.aade_mark}`}>{legalDocument.aade_mark}</div>
                            )}
                          </td>
                          <td className="max-w-40 px-1.5 py-1.5">{renderDocumentType(record, true)}</td>
                          <td className="whitespace-nowrap px-1.5 py-1.5 tabular-nums text-slate-700">{formatDate(document.issue_date)}</td>
                          <td className="min-w-36 max-w-80 px-1.5 py-1.5">
                            <div className="line-clamp-2 font-medium leading-tight text-slate-900" title={record.customerMatch.customer?.full_name || document.counterpart?.name || undefined}>{record.customerMatch.customer?.full_name || document.counterpart?.name || 'Άγνωστος αντισυμβαλλόμενος'}</div>
                            <div className="whitespace-nowrap font-mono text-[11px] text-slate-500">ΑΦΜ {document.counterpart?.vat_number || '—'}</div>
                          </td>
                          <td className={`hidden whitespace-nowrap px-2 py-2 text-slate-700 @min-[70rem]/ledger:table-cell ${TABLE_NUMBER}`}>{money(document.totals.net)}</td>
                          <td className={`hidden whitespace-nowrap px-2 py-2 text-slate-700 @min-[70rem]/ledger:table-cell ${TABLE_NUMBER}`}>{money(document.totals.vat)}</td>
                          <td className={`whitespace-nowrap px-1.5 py-1.5 ${TABLE_NUMBER}`}>
                            <div className="font-semibold text-slate-900">{money(document.totals.gross)}</div>
                            <div className="text-[11px] leading-tight text-slate-500 @min-[70rem]/ledger:hidden">καθ. {money(document.totals.net)}</div>
                            <div className="text-[11px] leading-tight text-slate-500 @min-[70rem]/ledger:hidden">ΦΠΑ {money(document.totals.vat)}</div>
                          </td>
                          <td className="px-1.5 py-1.5">
                            <div className="flex items-center gap-1">
                              {renderStatus(record)}
                              {renderCreditPairGlyph(record)}
                            </div>
                          </td>
                          <td className="sticky right-0 bg-inherit py-1.5 pl-1.5 pr-3">{renderActions(record, true)}</td>
                        </tr>
                        {open && <tr className="border-b border-slate-200"><td colSpan={11} className="p-0">{renderDetails(record)}</td></tr>}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex items-center min-h-11 gap-3 border-b border-slate-200 bg-slate-50 px-4 py-2 text-sm text-slate-600 lg:hidden">
              <SelectionCheckbox
                checked={allFilteredSelected}
                indeterminate={filteredSelectedCount > 0 && !allFilteredSelected}
                label={`Επιλογή όλων των ${formatNumber(filtered.length)} εγγραφών`}
                onChange={toggleAllFiltered}
              />
              Επιλογή όλων ({formatNumber(filtered.length)})
            </div>
            <div className="divide-y divide-slate-100 lg:hidden">
              {pageRecords.map((record, index) => {
                const start = monthStart(index);
                const document = record.document;
                const open = expanded.has(record.key);
                return (
                  <React.Fragment key={record.key}>
                  {start && (
                    <div className="flex items-baseline justify-between gap-3 bg-slate-50 px-4 py-2 text-sm font-semibold text-slate-900">
                      <h3>{monthLabel(start.month)} <span className="ml-1 font-normal text-slate-500">{formatNumber(start.stats?.count || 0)}</span></h3>
                      <span className="tabular-nums">{money(start.stats?.gross || 0)}</span>
                    </div>
                  )}
                  <article className={selectedKeys.has(record.key) ? 'bg-laurel-50' : undefined}>
                    <div className="flex items-start gap-3 px-4 pb-1 pt-3">
                      <div className="flex w-5 shrink-0 justify-center pt-1">
                        <SelectionCheckbox
                          checked={selectedKeys.has(record.key)}
                          label={`Επιλογή ${getLegalDocumentDisplayNumber(document)}`}
                          onChange={() => toggleSelected(record.key)}
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-3">
                          <span className="font-mono text-sm font-semibold text-slate-900">{getLegalDocumentDisplayNumber(document)}</span>
                          <span className="shrink-0 text-base font-semibold tabular-nums text-slate-900">{money(document.totals.gross)}</span>
                        </div>
                        <div className="mt-0.5 break-words text-sm font-medium text-slate-900">{record.customerMatch.customer?.full_name || document.counterpart?.name || 'Άγνωστος αντισυμβαλλόμενος'}</div>
                        <div className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-slate-500">
                          <span>{formatDate(document.issue_date)}</span>
                          <span className="font-mono">ΑΦΜ {document.counterpart?.vat_number || '—'}</span>
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                          {renderDocumentType(record)}
                          <span className="inline-flex items-center gap-1.5">{renderStatus(record)}{renderCreditPairGlyph(record)}</span>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center justify-between px-2 pb-1">
                      <IconButton
                        size="lg"
                        icon={open ? ChevronUp : ChevronDown}
                        label={`${open ? 'Σύμπτυξη' : 'Ανάπτυξη'} ${getLegalDocumentDisplayNumber(document)}`}
                        aria-expanded={open}
                        onClick={() => toggleExpanded(record.key)}
                      />
                      {renderActions(record, true)}
                    </div>
                    {open && renderDetails(record)}
                  </article>
                  </React.Fragment>
                );
              })}
            </div>
            </div>
          </>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-2.5">
          <div className="text-xs text-slate-500">
            {formatNumber(filtered.length)} από {formatNumber(sectionTotal)} εγγραφές
            {filtered.length > PAGE_SIZE && ` · εμφάνιση ${formatNumber((page - 1) * PAGE_SIZE + 1)}–${formatNumber(Math.min(page * PAGE_SIZE, filtered.length))}`}
          </div>
          {filtered.length > PAGE_SIZE && (
            <div className="flex items-center gap-2">
              <IconButton icon={ChevronLeft} label="Προηγούμενη σελίδα" bordered className="max-sm:h-11 max-sm:w-11" disabled={page <= 1} onClick={() => setPage((current) => current - 1)} />
              <span className="min-w-24 text-center text-sm tabular-nums text-slate-700">Σελίδα {formatNumber(page)} / {formatNumber(totalPages)}</span>
              <IconButton icon={ChevronRight} label="Επόμενη σελίδα" bordered className="max-sm:h-11 max-sm:w-11" disabled={page >= totalPages} onClick={() => setPage((current) => current + 1)} />
            </div>
          )}
        </div>
      </section>

      {selectedRecords.length > 0 && (
        <div className="sticky bottom-4 z-30 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-2xl bg-laurel-900 px-4 py-3 text-white shadow-lg lg:bottom-4">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <span className="text-sm font-semibold">
              {formatNumber(selectedRecords.length)} {selectedRecords.length === 1 ? 'επιλεγμένο' : 'επιλεγμένα'}
            </span>
            <span className="text-xs tabular-nums text-slate-300">Καθαρό {money(selectionTotals.net)}</span>
            <span className="text-xs tabular-nums text-slate-300">ΦΠΑ {money(selectionTotals.vat)}</span>
            <span className="text-xs font-semibold tabular-nums text-white">Σύνολο {money(selectionTotals.gross)}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedKeys(new Set())}
              className="min-h-11 rounded-lg px-3 text-sm font-semibold text-slate-300 transition-colors hover:bg-white/10 hover:text-white sm:min-h-9"
            >
              Καθαρισμός
            </button>
            <button
              type="button"
              onClick={() => setReportKeys(selectedRecords.map((record) => record.key))}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-white px-3 text-sm font-semibold text-slate-900 transition-colors hover:bg-slate-200 sm:min-h-9"
            >
              <FileChartColumn size={15} /> Αναφορά επιλεγμένων
            </button>
          </div>
        </div>
      )}

      {deliveryStatusDocument && (
        <DeliveryStatusModal document={deliveryStatusDocument} onClose={() => setDeliveryStatusDocument(null)} />
      )}
      {scannedDeliveryQr && (
        <DeliveryStatusModal qrUrl={scannedDeliveryQr} onClose={() => setScannedDeliveryQr(null)} />
      )}
      {scannerOpen && (
        <BarcodeScanner onScan={handleDeliveryQrScan} onClose={() => setScannerOpen(false)} />
      )}
      {reportKeys && (
        <LegalFinancialReportModal
          records={props.records}
          initialKeys={reportKeys}
          onClose={() => setReportKeys(null)}
        />
      )}
    </div>
  );
}
