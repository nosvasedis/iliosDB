import { formatCount, formatNumber } from '../../utils/numberFormat';
import React, { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BadgeCheck,
  Ban,
  Building2,
  CalendarDays,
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
  Link2,
  Loader2,
  PackageCheck,
  PackageSearch,
  Paperclip,
  Plus,
  Printer,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Truck,
  ScanLine,
  Undo2,
  Users,
  UserCheck,
  WalletCards,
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

const PAGE_SIZE = 50;

const euroFormatter = new Intl.NumberFormat('el-GR', {
  style: 'currency',
  currency: 'EUR',
});
const money = (value: number) => euroFormatter.format(Number(value || 0));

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
  draft: { label: 'Πρόχειρο', className: 'border-sky-200 bg-sky-50 text-sky-700', icon: FileClock },
  submitted: { label: 'Ελέγχεται η έκδοση', className: 'border-blue-200 bg-blue-50 text-blue-700', icon: Clock },
  sending: { label: 'Εκδίδεται', className: 'border-blue-200 bg-blue-50 text-blue-700', icon: Loader2 },
  issued: { label: 'Εκδόθηκε', className: 'border-emerald-200 bg-emerald-50 text-emerald-700', icon: Check },
  failed: { label: 'Χρειάζεται διόρθωση', className: 'border-red-200 bg-red-50 text-red-700', icon: X },
  cancelled: { label: 'Ακυρώθηκε', className: 'border-slate-300 bg-slate-100 text-slate-600', icon: Ban },
  converted: { label: 'Μετατράπηκε', className: 'border-violet-200 bg-violet-50 text-violet-700', icon: Copy },
  void: { label: 'Ακυρωμένο', className: 'border-slate-300 bg-slate-100 text-slate-500', icon: Ban },
} as const;

const matchPresentation = {
  matched: {
    label: 'Πλήρης αντιστοίχιση',
    className: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    icon: BadgeCheck,
  },
  partial: {
    label: 'Μερική αντιστοίχιση',
    className: 'border-amber-200 bg-amber-50 text-amber-700',
    icon: Sparkles,
  },
  ambiguous: {
    label: 'Διπλή εγγραφή ΑΦΜ',
    className: 'border-orange-200 bg-orange-50 text-orange-700',
    icon: AlertTriangle,
  },
  unmatched: {
    label: 'Δεν βρέθηκε αντιστοίχιση',
    className: 'border-red-200 bg-red-50 text-red-700',
    icon: AlertTriangle,
  },
  operational: {
    label: 'Λειτουργικό παραστατικό',
    className: 'border-sky-200 bg-sky-50 text-sky-700',
    icon: Truck,
  },
} as const;

const externalSourcePresentation: Record<LegalArchiveFilterState['externalSource'], string> = {
  all: 'Όλες οι πηγές',
  aade_sync: 'Συγχρονισμός ΑΑΔΕ',
  ilios: 'Έκδοση Ilios',
  proforma: 'Προτιμολόγιο',
};

const documentPresentation = {
  invoice: {
    label: 'Τιμολόγιο Πώλησης',
    icon: ReceiptText,
    badge: 'border-emerald-200 bg-emerald-100 text-emerald-900',
    row: 'border-l-4 border-l-emerald-500 bg-emerald-50/35 hover:bg-emerald-50/75',
    openRow: 'border-l-4 border-l-emerald-600 bg-emerald-50/80',
    mobile: 'border-l-4 border-l-emerald-500 bg-emerald-50/35',
    number: 'text-emerald-900',
  },
  credit: {
    label: 'Πιστωτικό Τιμολόγιο',
    icon: Undo2,
    badge: 'border-rose-200 bg-rose-100 text-rose-900',
    row: 'border-l-4 border-l-rose-500 bg-rose-50/35 hover:bg-rose-50/75',
    openRow: 'border-l-4 border-l-rose-600 bg-rose-50/80',
    mobile: 'border-l-4 border-l-rose-500 bg-rose-50/35',
    number: 'text-rose-900',
  },
  delivery_note: {
    label: 'Δελτίο Αποστολής',
    icon: Truck,
    badge: 'border-sky-200 bg-sky-100 text-sky-800',
    row: 'border-l-4 border-l-sky-300 bg-sky-50/20 hover:bg-sky-50/55',
    openRow: 'border-l-4 border-l-sky-400 bg-sky-50/65',
    mobile: 'border-l-4 border-l-sky-300 bg-sky-50/20',
    number: 'text-sky-800',
  },
  invoice_delivery: {
    label: 'Τιμολόγιο - Δελτίο Αποστολής',
    icon: PackageCheck,
    badge: 'border-teal-200 bg-teal-100 text-teal-900',
    row: 'border-l-4 border-l-teal-500 bg-teal-50/35 hover:bg-teal-50/75',
    openRow: 'border-l-4 border-l-teal-600 bg-teal-50/80',
    mobile: 'border-l-4 border-l-teal-500 bg-teal-50/35',
    number: 'text-teal-900',
  },
  service_invoice: {
    label: 'Τιμολόγιο Παροχής Υπηρεσιών',
    icon: Sparkles,
    badge: 'border-indigo-200 bg-indigo-100 text-indigo-900',
    row: 'border-l-4 border-l-indigo-500 bg-indigo-50/35 hover:bg-indigo-50/75',
    openRow: 'border-l-4 border-l-indigo-600 bg-indigo-50/80',
    mobile: 'border-l-4 border-l-indigo-500 bg-indigo-50/35',
    number: 'text-indigo-900',
  },
  proforma: {
    label: 'Προτιμολόγιο',
    icon: FileClock,
    badge: 'border-violet-200 bg-violet-100 text-violet-900',
    row: 'border-l-4 border-l-violet-400 bg-violet-50/30 hover:bg-violet-50/70',
    openRow: 'border-l-4 border-l-violet-500 bg-violet-50/75',
    mobile: 'border-l-4 border-l-violet-400 bg-violet-50/30',
    number: 'text-violet-900',
  },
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
      <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-500">
        Η ΑΑΔΕ δεν παρέχει κωδικό είδους για αυτή τη γραμμή. Δεν δημιουργείται τεχνητός κωδικός προϊόντος· συνδέστε παραγγελία για ασφαλή αναγνώριση.
      </div>
    );
  }

  return (
    <div className="grid gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-[minmax(0,1fr)_minmax(110px,180px)_auto]">
      <label className="min-w-0">
        <span className="mb-1 block text-[10px] font-black uppercase tracking-wide text-slate-500">Προϊόν καταλόγου</span>
        <input
          value={productSku}
          onChange={(event) => {
            setProductSku(event.target.value.trim());
            setVariantSuffix('');
          }}
          list={listId}
          placeholder="Κωδικός ή περιγραφή"
          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-bold text-slate-800 outline-hidden focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
        />
        <datalist id={listId}>
          {products.map((item) => (
            <option key={item.sku} value={item.sku}>{item.description || item.category}</option>
          ))}
        </datalist>
      </label>
      <label>
        <span className="mb-1 block text-[10px] font-black uppercase tracking-wide text-slate-500">Παραλλαγή</span>
        <select
          value={variantSuffix}
          onChange={(event) => setVariantSuffix(event.target.value)}
          disabled={!product}
          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-bold text-slate-800 outline-hidden disabled:bg-slate-100"
        >
          <option value="">Βασικό</option>
          {(product?.variants || []).filter((variant) => variant.suffix).map((variant) => (
            <option key={variant.suffix} value={variant.suffix}>{variant.suffix} · {variant.description}</option>
          ))}
        </select>
      </label>
      <div className="flex items-end gap-2">
        <button
          type="button"
          disabled={!product || busy}
          onClick={() => onSave(record, match, product!.sku, variantSuffix)}
          className="min-h-10 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-black text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300"
        >
          {busy ? <Loader2 size={15} className="animate-spin" /> : match.alias ? 'Ενημέρωση' : 'Αποθήκευση'}
        </button>
        {match.alias && (
          <button
            type="button"
            disabled={busy}
            onClick={() => onDelete(match.alias!)}
            className="min-h-10 rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-black text-red-600 hover:bg-red-50"
          >
            <X size={15} />
          </button>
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
    <div className="mt-3 rounded-xl border border-indigo-200 bg-indigo-50/50 p-3">
      <div className="flex flex-wrap items-end gap-2">
        <button
          type="button"
          onClick={() => void runLookup(false)}
          disabled={!isGreekVat || normalizedVat.length !== 9 || loading}
          className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-black text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-300"
        >
          {loading ? <Loader2 size={14} className="animate-spin" /> : <Building2 size={14} />}
          Εύρεση στοιχείων ΑΦΜ
        </button>
        {ready && (
          <>
            <label className="min-w-40">
              <span className="mb-1 block text-[10px] font-black uppercase tracking-wide text-indigo-700">
                Ημερομηνία επίσημου ελέγχου
              </span>
              <input
                type="date"
                value={referenceDate}
                onChange={(event) => setReferenceDate(event.target.value)}
                min={earliestReferenceDate}
                max={todayDate}
                className="w-full rounded-lg border border-indigo-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 outline-hidden focus:border-indigo-500"
              />
            </label>
            <button
              type="button"
              onClick={() => void runLookup(true)}
              disabled={!isGreekVat || normalizedVat.length !== 9 || loading}
              className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-indigo-300 bg-white px-3 py-2 text-xs font-black text-indigo-800 transition hover:bg-indigo-100 disabled:cursor-not-allowed disabled:bg-slate-100"
            >
              <BadgeCheck size={14} />
              Επίσημος έλεγχος ΑΑΔΕ
            </button>
          </>
        )}
      </div>
      <div className="mt-2 text-[11px] font-medium leading-5 text-indigo-800">
        {!isGreekVat
          ? 'Η συγκεκριμένη εύρεση αφορά ελληνικά ΑΦΜ. Για αλλοδαπό αντισυμβαλλόμενο διατηρούνται τα στοιχεία του παραστατικού.'
          : ready
          ? 'Η άμεση εύρεση μέσω VIES λειτουργεί ανεξάρτητα. Ο επίσημος έλεγχος ΑΑΔΕ προσθέτει ενεργότητα, ΔΟΥ, καθεστώς ΦΠΑ και δραστηριότητες.'
          : 'Η άμεση εύρεση επωνυμίας και διεύθυνσης μέσω VIES λειτουργεί χωρίς κωδικούς. Οι ειδικοί κωδικοί Μητρώου ΑΑΔΕ χρειάζονται μόνο για τον επίσημο εμπλουτισμένο έλεγχο.'}
      </div>

      {error && (
        <div className="mt-3 rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-bold text-red-700">
          {error}
        </div>
      )}

      {result && (
        <div className="mt-3 space-y-3 rounded-lg border border-indigo-100 bg-white p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full border px-2 py-1 text-xs font-black ${
              result.active === true
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                : result.active === false
                  ? 'border-red-200 bg-red-50 text-red-700'
                  : 'border-slate-200 bg-slate-50 text-slate-600'
            }`}>
              {isOfficialResult
                ? result.active === true
                  ? 'Ενεργό ΑΦΜ'
                  : result.active === false
                    ? 'Ανενεργό ΑΦΜ'
                    : 'Άγνωστη κατάσταση'
                : 'Βρέθηκαν δημόσια στοιχεία'}
            </span>
            <span className="text-xs font-bold text-slate-500">
              {resultSourceLabel}{isOfficialResult ? ` · στοιχεία στις ${result.referenceDate}` : ''}
            </span>
          </div>
          <div>
            <div className="font-black text-slate-900">{result.businessName || 'Χωρίς διαθέσιμη επωνυμία'}</div>
            {result.tradeName && <div className="text-sm font-bold text-slate-600">{result.tradeName}</div>}
          </div>
          <div className="grid gap-2 text-xs sm:grid-cols-2">
            {isOfficialResult && (
              <>
                <div><span className="font-black text-slate-500">ΔΟΥ:</span> {result.taxOfficeCode || '—'} {result.taxOfficeDescription || ''}</div>
                <div><span className="font-black text-slate-500">Μορφή:</span> {result.legalStatus || result.personType || '—'}</div>
                <div><span className="font-black text-slate-500">Ιδιότητα:</span> {result.businessStatus || '—'}</div>
                <div><span className="font-black text-slate-500">Κανονικό καθεστώς ΦΠΑ:</span> {result.normalVatRegime === true ? 'Ναι' : result.normalVatRegime === false ? 'Όχι' : '—'}</div>
                <div><span className="font-black text-slate-500">Έναρξη:</span> {result.registrationDate || '—'}</div>
                <div><span className="font-black text-slate-500">Διακοπή:</span> {result.stopDate || '—'}</div>
              </>
            )}
            <div className="sm:col-span-2">
              <span className="font-black text-slate-500">Έδρα:</span>{' '}
              {[result.address.street, result.address.number, result.address.postalCode, result.address.city].filter(Boolean).join(', ') || '—'}
            </div>
          </div>
          {!isOfficialResult && (
            <div className="rounded-lg bg-sky-50 px-3 py-2 text-xs font-medium text-sky-800">
              Η ενεργότητα, η ΔΟΥ, το καθεστώς ΦΠΑ και οι δραστηριότητες επιβεβαιώνονται μόνο από το επίσημο Μητρώο ΑΑΔΕ.
            </div>
          )}
          {result.activities.length > 0 && (
            <div>
              <div className="mb-1 text-[10px] font-black uppercase tracking-wide text-slate-500">Δραστηριότητες</div>
              <div className="space-y-1">
                {result.activities.map((activity, index) => (
                  <div key={`${activity.code}-${index}`} className="rounded-md bg-slate-50 px-2 py-1.5 text-xs text-slate-700">
                    <span className="font-mono font-black">{activity.code}</span>
                    {' · '}{activity.description}
                    {activity.kindDescription ? ` · ${activity.kindDescription}` : ''}
                  </div>
                ))}
              </div>
            </div>
          )}
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => onApply(result)}
              className="min-h-9 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-black text-indigo-800 transition hover:bg-indigo-100"
            >
              {customerLinked ? 'Ενημέρωση συνδεδεμένου πελάτη' : 'Δημιουργία πελάτη και σύνδεση'}
            </button>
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
        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-bold text-slate-800 outline-hidden focus:border-sky-500"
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
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => {
                setMode('whole');
                setAllocations([]);
              }}
              className={`rounded-md px-2 py-2 text-xs font-black ${mode === 'whole' ? 'bg-white text-sky-800 shadow-xs' : 'text-slate-500'}`}
            >
              Ολόκληρη παραγγελία
            </button>
            <button
              type="button"
              onClick={() => setMode('partial')}
              className={`rounded-md px-2 py-2 text-xs font-black ${mode === 'partial' ? 'bg-white text-sky-800 shadow-xs' : 'text-slate-500'}`}
            >
              Επιλεγμένες γραμμές
            </button>
          </div>

          {mode === 'partial' && (
            <div className="max-h-56 space-y-1 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2">
              {selectedOrder.items.map((item, index) => {
                const key = orderLineKey(selectedOrder, index);
                const allocation = allocations.find((candidate) => candidate.orderLineKey === key);
                return (
                  <div key={key} className="grid grid-cols-[auto_minmax(0,1fr)_76px] items-center gap-2 rounded-md px-2 py-1.5 hover:bg-slate-50">
                    <input
                      type="checkbox"
                      checked={!!allocation}
                      onChange={() => toggleLine(selectedOrder, index)}
                      className="h-4 w-4 accent-sky-600"
                    />
                    <div className="min-w-0 text-xs">
                      <div className="truncate font-black text-slate-800">{item.sku}{item.variant_suffix || ''}</div>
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
                      className="w-full rounded-md border border-slate-200 px-2 py-1 text-right text-xs font-black disabled:bg-slate-100"
                    />
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy || (mode === 'partial' && !allocations.some((allocation) => allocation.quantity > 0))}
              onClick={() => onSave({
                orderId: selectedOrder.id,
                mode,
                allocations: mode === 'partial'
                  ? allocations.filter((allocation) => allocation.quantity > 0)
                  : [],
              })}
              className="rounded-lg bg-sky-600 px-3 py-2 text-xs font-black text-white hover:bg-sky-700 disabled:bg-slate-300"
            >
              Αποθήκευση σύνδεσης
            </button>
            {record.linkedOrder && (
              <button
                type="button"
                disabled={busy}
                onClick={() => onSave(null)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-black text-slate-600 hover:bg-slate-50"
              >
                Αφαίρεση
              </button>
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
    print: 'border-sky-200 bg-sky-50 text-sky-700 hover:bg-sky-100',
    open: 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100',
    submit: 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100',
    retry: 'border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100',
    credit: 'border-violet-200 bg-violet-50 text-violet-700 hover:bg-violet-100',
    check: 'border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100',
    convert: 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100',
    attach: 'border-teal-200 bg-teal-50 text-teal-700 hover:bg-teal-100',
    danger: 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100',
  };
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={title}
      className={`inline-flex items-center justify-center border font-black transition disabled:cursor-not-allowed disabled:opacity-45 ${
        compact
          ? 'h-8 w-8 rounded-md'
          : 'min-h-8 gap-1.5 rounded-lg px-2.5 py-1 text-xs'
      } ${tones[tone]}`}
    >
      {children}
    </button>
  );
}

function ArchiveStatusGlyph({
  title,
  className,
  spinning,
  children,
}: {
  title: string;
  className: string;
  spinning?: boolean;
  children: React.ReactNode;
}) {
  return (
    <span
      title={title}
      aria-label={title}
      className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${className}`}
    >
      <span className={spinning ? 'animate-spin' : undefined}>{children}</span>
    </span>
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
      className={`inline-flex h-6 w-6 shrink-0 cursor-help items-center justify-center rounded-full border outline-hidden transition ${
        kind === 'origin'
          ? 'border-violet-200 bg-violet-50 text-violet-700'
          : 'border-rose-200 bg-rose-50 text-rose-700'
      } ${active ? 'scale-105 ring-2 ring-violet-300/70' : 'hover:ring-1 hover:ring-violet-200'}`}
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
      className="h-4 w-4 cursor-pointer accent-emerald-600"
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
  const archiveLegend = filters.scope === 'proforma'
    ? [documentPresentation.proforma]
    : [
        documentPresentation.invoice,
        documentPresentation.service_invoice,
        documentPresentation.invoice_delivery,
        documentPresentation.credit,
        documentPresentation.delivery_note,
      ];
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageRecords = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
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

  const renderMatchBadge = (record: LegalArchiveRecord, compact = false) => {
    const presentation = matchPresentation[record.matchState];
    const Icon = presentation.icon;
    const label = matchDetailLabel(record);
    const compactText = record.matchState === 'matched'
      ? 'Πλήρης'
      : record.matchState === 'partial'
        ? 'Μερική'
        : record.matchState === 'ambiguous'
          ? 'Διπλό ΑΦΜ'
          : record.matchState === 'operational'
            ? 'Διακίνηση'
            : 'Χωρίς';
    return (
      <span
        title={label}
        className={`inline-flex max-w-full items-center gap-1 truncate rounded-full border font-black ${
          compact ? 'px-1.5 py-0.5 text-[9px]' : 'px-2 py-1 text-[10px]'
        } ${presentation.className}`}
      >
        <Icon size={compact ? 10 : 12} /> {compact ? compactText : label}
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

  const renderStatusGlyph = (record: LegalArchiveRecord) => {
    const key = record.source === 'legal'
      ? legalStatusKey(record.document as LegalDocument)
      : (record.document as ProformaDocument).status;
    const glyph = statusGlyph[key as keyof typeof statusGlyph] || statusGlyph.draft;
    const Icon = glyph.icon;
    return (
      <ArchiveStatusGlyph title={glyph.label} className={glyph.className} spinning={key === 'sending'}>
        <Icon size={13} strokeWidth={2.4} />
      </ArchiveStatusGlyph>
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
        <div className={`flex justify-end ${compact ? 'flex-nowrap gap-1' : 'flex-wrap gap-1.5'}`} onClick={(event) => event.stopPropagation()}>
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
              className={`inline-flex cursor-pointer items-center justify-center border border-teal-200 bg-teal-50 text-teal-700 hover:bg-teal-100 ${
                compact ? 'h-8 w-8 rounded-md' : 'min-h-8 gap-1.5 rounded-lg px-2.5 py-1 text-xs font-black'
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
      <div className={`flex justify-end ${compact ? 'flex-nowrap gap-1' : 'flex-wrap gap-1.5'}`} onClick={(event) => event.stopPropagation()}>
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
      <div className="space-y-4 bg-slate-50/80 p-4">
        {props.readOnlyMaintenance && record.source === 'legal' && <p className="text-sm font-bold text-slate-600">Περιβάλλον παραστατικού: {(record.document as LegalDocument).environment === 'prod' ? 'Παραγωγή' : (record.document as LegalDocument).environment === 'dev' ? 'Δοκιμές' : 'Άγνωστο · χρειάζεται επιβεβαίωση'}</p>}
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="flex border-b border-slate-200 bg-slate-50/90">
            {([
              { id: 'party' as const, label: partyTabLabel, icon: isOperationalDeliveryNote ? UserCheck : Users, done: partyLinked },
              { id: 'order' as const, label: orderTabLabel, icon: isOperationalDeliveryNote ? Truck : Link2, done: isOperationalDeliveryNote ? true : orderLinked },
            ]).map((tab) => {
              const Icon = tab.icon;
              const active = activeLinkTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setLinkTabs((current) => ({ ...current, [record.key]: tab.id }))}
                  className={`flex min-h-11 flex-1 items-center justify-center gap-2 px-3 text-sm font-black transition ${
                    active
                      ? 'border-b-2 border-emerald-600 bg-white text-emerald-800'
                      : 'text-slate-500 hover:bg-white/70 hover:text-slate-700'
                  }`}
                >
                  <Icon size={15} />
                  {tab.label}
                  <span className={`inline-flex h-2 w-2 rounded-full ${tab.done ? 'bg-emerald-500' : 'bg-amber-400'}`} title={tab.done ? 'Συνδεδεμένο' : 'Εκκρεμεί'} />
                </button>
              );
            })}
          </div>

          <div className="p-4">
            {activeLinkTab === 'party' ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold text-slate-500">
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
                        className="w-full rounded-lg border border-sky-200 bg-white px-3 py-2 text-sm font-bold text-slate-800 outline-hidden focus:border-sky-500"
                      >
                        <option value="">Δεν έχει συνδεθεί με Πλασιέ</option>
                        {props.sellers.map((seller) => (
                          <option key={seller.id} value={seller.id}>{seller.full_name}</option>
                        ))}
                      </select>
                      <span className="inline-flex items-center gap-1.5 rounded-lg bg-sky-50 px-3 py-2 text-xs font-bold text-sky-800">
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
                            className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-left text-xs font-black text-sky-900 hover:bg-sky-100"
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
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-bold text-slate-800 outline-hidden focus:border-emerald-500"
                      >
                        <option value="">Δεν έχει αντιστοιχιστεί</option>
                        {props.customers.map((customer) => (
                          <option key={customer.id} value={customer.id}>
                            {customer.full_name} · ΑΦΜ {customer.vat_number || '—'}
                          </option>
                        ))}
                      </select>
                      <span className="inline-flex items-center rounded-lg bg-slate-100 px-3 py-2 text-xs font-bold text-slate-600">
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
                      <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3">
                        <div className="mb-2 text-xs font-bold text-amber-900">
                          {record.customerMatch.explanation}. Επιλέξτε τη σωστή εγγραφή:
                        </div>
                        <div className="grid gap-2 sm:grid-cols-2">
                          {record.customerMatch.candidates.slice(0, 4).map((customer) => (
                            <button
                              key={customer.id}
                              type="button"
                              onClick={() => props.onLinkCustomer(record, customer.id)}
                              disabled={props.mutating}
                              className={`rounded-lg border bg-white p-3 text-left transition hover:border-emerald-400 hover:bg-emerald-50 ${
                                record.customerMatch.recommendedCustomer?.id === customer.id
                                  ? 'border-emerald-300 ring-1 ring-emerald-100'
                                  : 'border-slate-200'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="truncate text-xs font-black text-slate-900">{customer.full_name}</span>
                                {record.customerMatch.recommendedCustomer?.id === customer.id && (
                                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[9px] font-black text-emerald-700">
                                    Προτεινόμενο
                                  </span>
                                )}
                              </div>
                              <div className="mt-1 text-[11px] font-bold text-slate-500">ΑΦΜ {customer.vat_number || '—'}</div>
                              <div className="mt-2 text-[11px] font-black text-emerald-700">Σύνδεση πελάτη</div>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                )}
                <div className="text-xs text-slate-500">
                  Πηγή: {record.document.counterpart?.name || 'χωρίς επωνυμία'} · ΑΦΜ {record.document.counterpart?.vat_number || '—'}
                  {' · '}
                  {[record.document.counterpart?.address?.street, record.document.counterpart?.address?.number]
                    .filter(Boolean).join(' ') || 'Χωρίς οδό'}
                  {' · '}
                  {[record.document.counterpart?.address?.postal_code, record.document.counterpart?.address?.city]
                    .filter(Boolean).join(' ') || 'χωρίς πόλη'}
                  {' · '}
                  {formatCountryDisplayName(record.document.counterpart?.country)} / υποκ. {formatNumber(record.document.counterpart?.branch ?? 0)}
                </div>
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
                  <p className="text-sm font-medium leading-6 text-sky-900">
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
                    <div className="text-xs font-medium text-slate-500">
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

        {record.deliveryNoteCandidate && !record.linkedDeliveryNote && (
          <section className="rounded-xl border border-amber-200 bg-amber-50/70 p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-amber-900">
                  <Sparkles size={17} />
                  <h3 className="font-black">Πιθανό σχετικό Δελτίο Αποστολής</h3>
                </div>
                <div className="mt-1 text-sm font-black text-slate-900">
                  {getLegalDocumentDisplayNumber(record.deliveryNoteCandidate.document)} — {formatCount(record.deliveryNoteCandidate.uniqueItemCount, 'κωδικός', 'κωδικοί')}, {formatCount(record.deliveryNoteCandidate.totalQuantity, 'τεμάχιο', 'τεμάχια')}
                </div>
                <p className="mt-1 text-xs font-medium leading-5 text-amber-900/80">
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
          <section className="overflow-hidden rounded-xl border border-sky-200 bg-white">
            <div className="flex flex-col gap-3 border-b border-sky-100 bg-sky-50/70 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex items-center gap-2 text-sky-900">
                  <Truck size={17} />
                  <h3 className="font-black">Προϊόντα από συνδεδεμένο Δελτίο Αποστολής</h3>
                </div>
                <div className="mt-1 text-xs font-bold text-sky-800">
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
            <div className="divide-y divide-sky-50">
              {record.linkedDeliveryNote.lineMatches.map((match) => (
                <div key={match.line.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-2.5">
                  <div className="min-w-0">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="shrink-0 rounded-sm bg-sky-100 px-1.5 py-0.5 font-mono text-[10px] font-black text-sky-900">
                        {match.rawItemCode || match.masterSku || 'χωρίς κωδικό'}
                      </span>
                      <span className="truncate text-xs font-bold text-slate-700" title={match.line.source_metadata?.item_description || match.line.description}>
                        {match.line.source_metadata?.item_description || match.line.description}
                      </span>
                    </div>
                  </div>
                  <div className="whitespace-nowrap text-xs font-black text-slate-800">
                    {formatNumber(Number(match.line.quantity || 0))} τεμ.
                  </div>
                </div>
              ))}
            </div>
            <div className="border-t border-sky-100 bg-sky-50/40 px-4 py-2 text-[11px] font-medium text-sky-900">
              Οι κωδικοί και οι ποσότητες προέρχονται από το συνδεδεμένο Δελτίο Αποστολής. Η αξία του τιμολογίου παραμένει η επίσημη συγκεντρωτική αξία της ΑΑΔΕ και δεν κατανέμεται τεχνητά ανά προϊόν.
            </div>
          </section>
        )}

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <div>
              <h3 className="font-black text-slate-900">Γραμμές και προϊόντα</h3>
              <div className="text-xs font-medium text-slate-500">
                {formatNumber(record.lines.length)} γραμμές · πηγή {externalSourcePresentation[externalSource]}
              </div>
            </div>
            <PackageSearch size={19} className="text-slate-400" />
          </div>
          <div className="divide-y divide-slate-100">
            {record.lineMatches.length === 0 ? (
              <div className="p-6 text-center text-sm font-medium text-slate-500">Δεν υπάρχουν αποθηκευμένες γραμμές.</div>
            ) : record.lineMatches.map((match) => (
              <div key={match.line.id} className="space-y-2 p-3">
                <div className="grid items-start gap-3 md:grid-cols-[minmax(0,1fr)_72px_105px]">
                  <div className="min-w-0">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="rounded-sm bg-slate-100 px-1.5 py-0.5 font-mono font-black text-slate-700">
                        {match.rawItemCode || 'χωρίς κωδικό είδους'}
                      </span>
                      {match.product || match.method === 'legal_service' ? (
                        <span className="inline-flex min-w-0 items-center gap-1 font-black text-emerald-700">
                          <ChevronRight size={12} />
                          <span className="font-mono">{match.masterSku}{match.variantSuffix || ''}</span>
                          <span className="truncate font-sans font-bold text-emerald-600">
                            ({match.method === 'legal_service' ? 'χρέωση παραστατικού' : match.method === 'alias' ? 'κανόνας' : match.method === 'order' ? 'παραγγελία' : 'κατάλογος'})
                          </span>
                        </span>
                      ) : isOperationalDeliveryNote ? (
                        <span className="font-bold text-sky-700">
                          Κατηγορία διακίνησης
                        </span>
                      ) : (
                        <span className="font-black text-red-700">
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
                          className="ml-1 rounded-sm px-1.5 py-0.5 font-black text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                        >
                          {editingAliases.has(match.line.id) ? 'Κλείσιμο' : 'Αλλαγή'}
                        </button>
                      )}
                    </div>
                    <div className="mt-1 truncate text-sm font-bold text-slate-800" title={match.virtualLabel || match.product?.description || match.line.source_metadata?.item_description || match.line.description}>
                      {match.virtualLabel || match.product?.description || match.line.source_metadata?.item_description || match.line.description}
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-slate-500">
                      {match.method === 'legal_service' ? 'Χρέωση μόνο για παραστατικά' : match.product?.category || 'Άγνωστη κατηγορία'}
                      {match.line.source_metadata?.line_comments ? ` · ${match.line.source_metadata.line_comments}` : ''}
                    </div>
                  </div>
                  <div className="text-right text-xs">
                    <div className="text-[9px] font-black uppercase tracking-wide text-slate-400">Ποσ.</div>
                    <div className="font-black text-slate-800">{formatNumber(match.line.quantity)}</div>
                    <div className="text-[10px] text-slate-500">Μ.Μ. {formatNumber(match.line.measurement_unit || 1)}</div>
                  </div>
                  <div className="text-right text-xs">
                    <div className="text-[9px] font-black uppercase tracking-wide text-slate-400">Καθαρή / Σύνολο</div>
                    <div className="font-bold text-slate-600">{money(match.line.net_value)}</div>
                    <div className="font-black text-slate-900">{money(match.line.gross_value)}</div>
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
        </section>

        {documentNotes && (
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">
            <span className="font-black text-slate-800">Σημειώσεις:</span> {documentNotes}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-medium text-slate-500">
            {record.source === 'legal' && (record.document as LegalDocument).aade_uid
              ? `UID ${(record.document as LegalDocument).aade_uid}`
              : 'Εσωτερική εγγραφή συστήματος'}
          </div>
          {renderActions(record)}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <IssuedSkuSearch records={props.records} loading={props.loading} renderDetails={renderDetails} />
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="border-b border-slate-100 bg-white p-4 sm:p-5">
          <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <div className="rounded-xl bg-emerald-50 p-2 text-emerald-700 ring-1 ring-emerald-100"><FileText size={20} /></div>
                <div>
                  <h2 className="text-lg font-black text-slate-950">Αρχείο παραστατικών</h2>
                  <p className="text-sm font-medium text-slate-500">Κάθε κατάσταση στη δική της, καθαρή ενότητα.</p>
                </div>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setScannerOpen(true)}
                title="Σκανάρετε το QR «Διακίνηση» ενός δελτίου: δικού σας για έναρξη/παράδοση, προμηθευτή για παραλαβή"
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-sky-200 bg-white px-4 py-2 text-sm font-black text-sky-800 shadow-xs transition hover:bg-sky-50"
              >
                <ScanLine size={17} /> Σάρωση QR διακίνησης
              </button>
              <button
                type="button"
                onClick={() => setReportKeys([])}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-white px-4 py-2 text-sm font-black text-emerald-800 shadow-xs transition hover:bg-emerald-50"
              >
                <FileChartColumn size={17} /> Οικονομική αναφορά
              </button>
              <button
                type="button"
                onClick={props.onCreate}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-black text-white shadow-xs transition hover:bg-emerald-700"
              >
                <Plus size={17} /> Νέο παραστατικό
              </button>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-1 sm:flex sm:w-fit">
            {([
              ['legal', 'Παραστατικά', sourceCounts.legal, ReceiptText],
              ['drafts', 'Πρόχειρα & προς διόρθωση', sourceCounts.drafts, FileClock],
              ['proforma', 'Προτιμολόγια', sourceCounts.proforma, FileText],
            ] as const).map(([scope, label, count, Icon]) => (
              <button
                key={scope}
                type="button"
                onClick={() => setFilters((current) => ({
                  ...current,
                  scope,
                  status: 'all',
                  documentKind: 'all',
                  externalSource: 'all',
                }))}
                className={`inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-black transition sm:min-w-36 ${filters.scope === scope ? 'bg-white text-emerald-800 shadow-xs ring-1 ring-slate-200' : 'text-slate-500 hover:bg-white/70 hover:text-slate-800'}`}
              >
                <Icon size={14} /> {label} <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">{formatNumber(count)}</span>
              </button>
            ))}
          </div>

          <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs font-medium leading-relaxed text-slate-600">
            {filters.scope === 'drafts'
              ? <><span className="font-black text-slate-800">Πρόχειρα & προς διόρθωση</span> · Δεν έχουν ΜΑΡΚ: πρόχειρα που δεν στάλθηκαν και αποστολές που απέρριψε ο πάροχος. Ανοίξτε τα για διόρθωση και νέα αποστολή — δεν δημιουργείται διπλό παραστατικό.</>
              : filters.scope === 'proforma'
                ? <><span className="font-black text-slate-800">Προτιμολόγια</span> · Εμπορικά έγγραφα χωρίς MARK, χωριστά από τα φορολογικά παραστατικά.</>
                : <><span className="font-black text-slate-800">Παραστατικά</span> · Εκδοθέντα, υποβληθέντα ή ακυρωμένα. Πρόχειρα και απορριφθέντα χωρίς ΜΑΡΚ είναι στα «Πρόχειρα».</>}
          </div>

          <div className="mt-4 grid gap-2 lg:grid-cols-[minmax(260px,1fr)_220px_auto]">
            <label className="relative">
              <Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                value={filters.query}
                onChange={(event) => setFilters((current) => ({ ...current, query: event.target.value }))}
                placeholder="Αναζήτηση σε πελάτη, ΑΦΜ, MARK, αριθμό, κωδικό ή προϊόν…"
                className="min-h-11 w-full rounded-xl border border-slate-200 bg-white py-2 pl-10 pr-10 text-sm font-semibold text-slate-800 outline-hidden focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
              />
              {filters.query && (
                <button
                  type="button"
                  onClick={() => setFilters((current) => ({ ...current, query: '' }))}
                  aria-label="Καθαρισμός αναζήτησης"
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-sm p-1 text-slate-400 hover:bg-slate-100"
                >
                  <X size={15} />
                </button>
              )}
            </label>
            <select
              value={filters.datePreset}
              onChange={(event) => setFilters((current) => ({
                ...current,
                datePreset: event.target.value as LegalArchiveFilterState['datePreset'],
              }))}
              className="min-h-11 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold text-slate-700 outline-hidden focus:border-emerald-500"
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
            <button
              type="button"
              onClick={() => setAdvancedOpen((current) => !current)}
              aria-expanded={advancedOpen}
              aria-controls="legal-archive-advanced-filters"
              className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border px-4 py-2 text-sm font-black transition ${advancedOpen || activeFilterCount ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}
            >
              <SlidersHorizontal size={17} /> Φίλτρα
              {activeFilterCount > 0 && <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] text-white">{formatNumber(activeFilterCount)}</span>}
              {advancedOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            </button>
          </div>

          {filters.datePreset === 'specific_month' && (
            <div className="mt-2 max-w-xs">
              <input
                type="month"
                value={filters.month}
                onChange={(event) => setFilters((current) => ({ ...current, month: event.target.value }))}
                className="min-h-10 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold text-slate-700"
              />
            </div>
          )}
          {filters.datePreset === 'custom' && (
            <div className="mt-2 grid max-w-xl grid-cols-2 gap-2">
              <input
                type="date"
                value={filters.dateFrom}
                onChange={(event) => setFilters((current) => ({ ...current, dateFrom: event.target.value }))}
                className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold text-slate-700"
              />
              <input
                type="date"
                value={filters.dateTo}
                onChange={(event) => setFilters((current) => ({ ...current, dateTo: event.target.value }))}
                className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold text-slate-700"
              />
            </div>
          )}

          {advancedOpen && (
            <div id="legal-archive-advanced-filters" className="mt-3 grid gap-3 rounded-xl border border-slate-200 bg-white/90 p-3 sm:grid-cols-2 xl:grid-cols-6">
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
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-bold text-slate-700"
                />
                <datalist id="legal-archive-customer-options">
                  {props.customers.map((customer) => (
                    <option key={customer.id} value={customerOptionLabel(customer)} />
                  ))}
                </datalist>
              </label>
              <select value={filters.documentKind} onChange={(event) => setFilters((current) => ({ ...current, documentKind: event.target.value as LegalArchiveFilterState['documentKind'] }))} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-bold text-slate-700">
                <option value="all">Όλοι οι τύποι</option>
                <option value="invoice">Τιμολόγια</option>
                <option value="credit">Πιστωτικά</option>
                <option value="delivery_note">Δελτία αποστολής</option>
                <option value="invoice_delivery">Τιμολόγια-ΔΑ</option>
                <option value="proforma">Προτιμολόγια</option>
              </select>
              <select value={filters.status} onChange={(event) => setFilters((current) => ({ ...current, status: event.target.value as LegalArchiveFilterState['status'] }))} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-bold text-slate-700">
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
              <select value={filters.externalSource} onChange={(event) => setFilters((current) => ({ ...current, externalSource: event.target.value as LegalArchiveFilterState['externalSource'] }))} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-bold text-slate-700">
                <option value="all">Όλες οι πηγές</option>
                <option value="aade_sync">Συγχρονισμός ΑΑΔΕ</option>
                <option value="ilios">Έκδοση Ilios</option>
                <option value="proforma">Προτιμολόγια</option>
              </select>
              <select value={filters.matchState} onChange={(event) => setFilters((current) => ({ ...current, matchState: event.target.value as LegalArchiveFilterState['matchState'] }))} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-bold text-slate-700">
                <option value="all">Όλες οι αντιστοιχίσεις</option>
                <option value="matched">Πλήρως αντιστοιχισμένα</option>
                <option value="partial">Μερικώς αντιστοιχισμένα</option>
                <option value="ambiguous">Διπλές εγγραφές ίδιου ΑΦΜ</option>
                <option value="unmatched">Χωρίς αντιστοίχιση</option>
                <option value="operational">Λειτουργικά παραστατικά</option>
              </select>
              <select value={filters.productSku} onChange={(event) => setFilters((current) => ({ ...current, productSku: event.target.value }))} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-bold text-slate-700">
                <option value="">Όλα τα προϊόντα</option>
                {props.products.map((product) => <option key={product.sku} value={product.sku}>{product.sku} · {product.description || product.category}</option>)}
              </select>
              <select value={filters.sort} onChange={(event) => setFilters((current) => ({ ...current, sort: event.target.value as LegalArchiveFilterState['sort'] }))} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-bold text-slate-700">
                <option value="date_desc">Νεότερα πρώτα</option>
                <option value="date_asc">Παλαιότερα πρώτα</option>
                <option value="gross_desc">Μεγαλύτερη αξία</option>
                <option value="gross_asc">Μικρότερη αξία</option>
                <option value="customer_asc">Πελάτης Α-Ω</option>
              </select>
              <button type="button" onClick={resetFilters} className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-black text-slate-600 hover:bg-slate-50">
                <RotateCcw size={15} /> Καθαρισμός
              </button>
            </div>
          )}
          {activeFilterChips.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-2" aria-label="Ενεργά φίλτρα">
              <span className="text-[10px] font-black uppercase tracking-wide text-slate-400">Ενεργά φίλτρα</span>
              {activeFilterChips.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  onClick={() => setFilters((current) => ({ ...current, ...chip.clear }))}
                  className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-black text-emerald-800 hover:bg-emerald-100"
                  aria-label={`Αφαίρεση φίλτρου ${chip.label}`}
                >
                  {chip.label} <X size={12} />
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-5">
        {[
          { label: 'Εγγραφές', value: formatNumber(stats.count), icon: FileText, tone: 'text-slate-700', bg: 'bg-slate-50 border-slate-200' },
          { label: 'Καθαρή αξία', value: money(stats.net), icon: WalletCards, tone: 'text-sky-700', bg: 'bg-sky-50 border-sky-200' },
          { label: 'ΦΠΑ', value: money(stats.vat), icon: CalendarDays, tone: 'text-violet-700', bg: 'bg-violet-50 border-violet-200' },
          { label: 'Σύνολο', value: money(stats.gross), icon: WalletCards, tone: 'text-emerald-700', bg: 'bg-emerald-50 border-emerald-200' },
          {
            label: 'Αντιστοίχιση εμπορικών',
            value: stats.reviewable ? `${formatNumber(stats.matched)} από ${formatNumber(stats.reviewable)}` : '—',
            detail: `${formatNumber(stats.needsReview)} χρειάζονται έλεγχο${stats.operational ? ` · ${formatNumber(stats.operational)} λειτουργικά εκτός αξιολόγησης` : ''}`,
            icon: stats.needsReview ? AlertTriangle : BadgeCheck,
            tone: stats.needsReview ? 'text-amber-700' : 'text-emerald-700',
            bg: stats.needsReview ? 'bg-amber-50 border-amber-200' : 'bg-emerald-50 border-emerald-200',
          },
        ].map((card) => (
          <div key={card.label} className={`rounded-xl border p-3 sm:p-4 ${card.bg}`}>
            <div className={`flex items-center gap-2 text-[10px] font-black uppercase tracking-wide ${card.tone}`}><card.icon size={14} /> {card.label}</div>
            <div className="mt-2 text-lg font-black text-slate-950">{card.value}</div>
            {'detail' in card && card.detail && (
              <div className="mt-1 text-[10px] font-bold text-slate-500">{card.detail}</div>
            )}
          </div>
        ))}
      </div>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="flex flex-col gap-3 border-b border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="text-sm font-bold text-slate-600">
              {formatNumber(filtered.length)} από {formatNumber(sectionTotal)} εγγραφές
            </div>
            <div className="mt-2 flex flex-wrap gap-2" aria-label="Χρωματική σήμανση τύπων παραστατικών">
              {archiveLegend.map((presentation) => {
                const Icon = presentation.icon;
                return (
                  <span key={presentation.label} className={`inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[10px] font-black ${presentation.badge}`}>
                    <Icon size={11} /> {presentation.label}
                  </span>
                );
              })}
            </div>
          </div>
          {activeFilterCount > 0 && (
            <button type="button" onClick={resetFilters} className="inline-flex items-center gap-1 text-xs font-black text-emerald-700 hover:text-emerald-800">
              <X size={14} /> Καθαρισμός φίλτρων
            </button>
          )}
        </div>

        {props.loading ? (
          <div className="flex min-h-64 items-center justify-center text-slate-500"><Loader2 size={28} className="animate-spin" /></div>
        ) : pageRecords.length === 0 ? (
          <div className="flex min-h-64 flex-col items-center justify-center gap-3 px-5 text-center">
            <div className="rounded-2xl bg-slate-100 p-4 text-slate-400"><PackageSearch size={30} /></div>
            <div>
              <div className="font-black text-slate-800">
                {filters.scope === 'drafts' ? 'Δεν υπάρχουν πρόχειρα παραστατικά' : filters.scope === 'proforma' ? 'Δεν βρέθηκαν προτιμολόγια' : 'Δεν βρέθηκαν παραστατικά'}
              </div>
              <div className="mt-1 text-sm font-medium text-slate-500">
                {filters.scope === 'drafts' && activeFilterCount === 0
                  ? 'Όταν αποθηκεύετε ένα πρόχειρο από τη Δημιουργία, θα εμφανίζεται αποκλειστικά εδώ.'
                  : 'Δοκιμάστε διαφορετικά φίλτρα ή καθαρίστε την αναζήτηση.'}
              </div>
            </div>
            <button type="button" onClick={resetFilters} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-black text-slate-700">Καθαρισμός</button>
          </div>
        ) : (
          <>
            <div ref={listFrameRef} className="relative">
              <svg className="pointer-events-none absolute inset-0 z-20 h-full w-full overflow-visible" aria-hidden="true">
                {threadPaths.map((d, index) => (
                  <g key={`${creditThread?.originId || 'thread'}-${index}`}>
                    <path d={d} fill="none" stroke="rgb(139 92 246)" strokeWidth="7" strokeLinecap="round" opacity="0.08" />
                    <path d={d} fill="none" stroke="rgb(124 58 237)" strokeWidth="1.15" strokeLinecap="round" opacity="0.42" />
                  </g>
                ))}
              </svg>
            <div className="hidden overflow-x-auto lg:block">
              <table className="min-w-full text-sm">
                <thead className="bg-slate-50 text-left text-[10px] font-black uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="w-8 py-2 pl-3 pr-1">
                      <SelectionCheckbox
                        checked={allFilteredSelected}
                        indeterminate={filteredSelectedCount > 0 && !allFilteredSelected}
                        label={`Επιλογή όλων των ${formatNumber(filtered.length)} εγγραφών`}
                        onChange={toggleAllFiltered}
                      />
                    </th>
                    <th className="w-9 px-2 py-2" />
                    <th className="whitespace-nowrap px-2 py-2">Παραστατικό</th>
                    <th className="px-2 py-2">Αντισυμβαλλόμενος</th>
                    <th className="px-2 py-2">Κατάσταση</th>
                    <th className="px-2 py-2 text-right">Σύνολο</th>
                    <th className="px-2 py-2 text-right">Ενέργειες</th>
                  </tr>
                </thead>
                <tbody>
                  {pageRecords.map((record) => {
                    const document = record.document;
                    const open = expanded.has(record.key);
                    const presentation = getDocumentPresentation(record);
                    const DocumentIcon = presentation.icon;
                    const legalDocument = record.source === 'legal' ? document as LegalDocument : null;
                    return (
                      <React.Fragment key={record.key}>
                        <tr className={`border-b border-slate-100 transition-colors ${open ? presentation.openRow : presentation.row}`}>
                          <td className="py-1.5 pl-3 pr-1">
                            <SelectionCheckbox
                              checked={selectedKeys.has(record.key)}
                              label={`Επιλογή ${getLegalDocumentDisplayNumber(document)}`}
                              onChange={() => toggleSelected(record.key)}
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <button
                              type="button"
                              onClick={() => toggleExpanded(record.key)}
                              aria-expanded={open}
                              aria-label={`${open ? 'Σύμπτυξη' : 'Ανάπτυξη'} ${getLegalDocumentDisplayNumber(document)}`}
                              className="rounded-md p-1 text-slate-500 hover:bg-white/80"
                            >
                              {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                            </button>
                          </td>
                          <td className="px-2 py-1.5">
                            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                              <span className={`whitespace-nowrap text-sm font-black leading-none ${presentation.number}`}>
                                {getLegalDocumentDisplayNumber(document)}
                              </span>
                              <span className="whitespace-nowrap text-[11px] font-bold text-slate-500">{document.issue_date}</span>
                              {record.source === 'proforma' && <span className="inline-flex rounded-full bg-violet-100 px-1.5 py-0.5 text-[9px] font-black leading-none text-violet-800">Προτιμολόγιο</span>}
                              <span className={`inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0.5 text-[9px] font-bold leading-none ${presentation.badge}`}>
                                <DocumentIcon size={9} /> {presentation.label}
                              </span>
                            </div>
                          </td>
                          <td className="px-2 py-1.5">
                            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                              <span className="truncate font-bold text-slate-800">{record.customerMatch.customer?.full_name || document.counterpart?.name || 'Άγνωστος αντισυμβαλλόμενος'}</span>
                              <span className="whitespace-nowrap font-mono text-[11px] text-slate-500">ΑΦΜ {document.counterpart?.vat_number || '—'}</span>
                            </div>
                          </td>
                          <td className="px-2 py-1.5">
                            <div className="flex items-center gap-1.5">
                              {renderStatusGlyph(record)}
                              {renderCreditPairGlyph(record)}
                              {legalDocument?.aade_mark && (
                                <span className="max-w-32 truncate font-mono text-[10px] text-slate-400" title={legalDocument.aade_mark}>
                                  {legalDocument.aade_mark}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-2 py-1.5 text-right">
                            <div className="font-black leading-none text-slate-950">{money(document.totals.gross)}</div>
                            <div className="mt-0.5 text-[10px] text-slate-500">καθ. {money(document.totals.net)}</div>
                          </td>
                          <td className="px-2 py-1.5">{renderActions(record, true)}</td>
                        </tr>
                        {open && <tr><td colSpan={7} className="p-0">{renderDetails(record)}</td></tr>}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-2 text-xs font-black text-slate-600 lg:hidden">
              <SelectionCheckbox
                checked={allFilteredSelected}
                indeterminate={filteredSelectedCount > 0 && !allFilteredSelected}
                label={`Επιλογή όλων των ${formatNumber(filtered.length)} εγγραφών`}
                onChange={toggleAllFiltered}
              />
              Επιλογή όλων ({formatNumber(filtered.length)})
            </div>
            <div className="divide-y divide-slate-100 lg:hidden">
              {pageRecords.map((record) => {
                const document = record.document;
                const open = expanded.has(record.key);
                const presentation = getDocumentPresentation(record);
                const DocumentIcon = presentation.icon;
                return (
                  <article key={record.key} className={presentation.mobile}>
                    <div className="flex items-start gap-2 px-3 py-2">
                      <div className="mt-1.5 pl-1">
                        <SelectionCheckbox
                          checked={selectedKeys.has(record.key)}
                          label={`Επιλογή ${getLegalDocumentDisplayNumber(document)}`}
                          onChange={() => toggleSelected(record.key)}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => toggleExpanded(record.key)}
                        aria-expanded={open}
                        aria-label={`${open ? 'Σύμπτυξη' : 'Ανάπτυξη'} ${getLegalDocumentDisplayNumber(document)}`}
                        className="mt-0.5 rounded-md p-1 text-slate-500 hover:bg-white/70"
                      >
                        {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className={`font-black leading-none ${presentation.number}`}>{getLegalDocumentDisplayNumber(document)}</span>
                              <span className={`inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0.5 text-[9px] font-black ${presentation.badge}`}>
                                <DocumentIcon size={10} /> {presentation.label}
                              </span>
                            </div>
                            <div className="mt-1 truncate text-xs font-bold text-slate-800">{record.customerMatch.customer?.full_name || document.counterpart?.name || 'Άγνωστος αντισυμβαλλόμενος'}</div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                              <span>{document.issue_date}</span>
                              <span className="font-mono">ΑΦΜ {document.counterpart?.vat_number || '—'}</span>
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            {renderStatusGlyph(record)}
                            {renderCreditPairGlyph(record)}
                            <div className="text-right font-black leading-none text-slate-950">{money(document.totals.gross)}</div>
                          </div>
                        </div>
                        <div className="mt-2 flex justify-end">
                          {renderActions(record, true)}
                        </div>
                      </div>
                    </div>
                    {open && renderDetails(record)}
                  </article>
                );
              })}
            </div>
            </div>
          </>
        )}

        {filtered.length > PAGE_SIZE && (
          <div className="flex flex-col gap-3 border-t border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-xs font-bold text-slate-500">
              Εμφάνιση {formatNumber((page - 1) * PAGE_SIZE + 1)}–{formatNumber(Math.min(page * PAGE_SIZE, filtered.length))} από {formatNumber(filtered.length)}
            </div>
            <div className="flex items-center justify-center gap-2">
              <button type="button" aria-label="Προηγούμενη σελίδα" disabled={page <= 1} onClick={() => setPage((current) => current - 1)} className="rounded-lg border border-slate-200 p-2 text-slate-600 disabled:opacity-40"><ChevronLeft size={16} /></button>
              <span className="min-w-24 text-center text-sm font-black text-slate-700">Σελίδα {formatNumber(page)} / {formatNumber(totalPages)}</span>
              <button type="button" aria-label="Επόμενη σελίδα" disabled={page >= totalPages} onClick={() => setPage((current) => current + 1)} className="rounded-lg border border-slate-200 p-2 text-slate-600 disabled:opacity-40"><ChevronRight size={16} /></button>
            </div>
          </div>
        )}
      </section>

      {selectedRecords.length > 0 && (
        <div className="sticky bottom-20 z-30 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-2xl bg-slate-900 px-4 py-3 text-white shadow-xl lg:bottom-4">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <span className="text-sm font-black">
              {formatNumber(selectedRecords.length)} {selectedRecords.length === 1 ? 'επιλεγμένο' : 'επιλεγμένα'}
            </span>
            <span className="text-xs font-bold text-slate-400">Καθαρό {money(selectionTotals.net)}</span>
            <span className="text-xs font-bold text-slate-400">ΦΠΑ {money(selectionTotals.vat)}</span>
            <span className="text-xs font-black text-emerald-300">Σύνολο {money(selectionTotals.gross)}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedKeys(new Set())}
              className="min-h-9 rounded-lg px-3 py-1.5 text-xs font-black text-slate-400 transition hover:bg-white/10 hover:text-white"
            >
              Καθαρισμός
            </button>
            <button
              type="button"
              onClick={() => setReportKeys(selectedRecords.map((record) => record.key))}
              className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-black text-white transition hover:bg-emerald-400"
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
