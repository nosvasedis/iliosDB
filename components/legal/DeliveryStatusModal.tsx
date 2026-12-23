import Spinner from '../ui/Spinner';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, ArrowLeft, Ban, CheckCircle2, CircleDot, PackageCheck, PackageMinus, PackageX, Play, Plus, RefreshCw, RotateCcw, ThumbsUp, Trash2, Truck,
} from 'lucide-react';
import type { LegalDocument } from '../../types';
import { api } from '../../lib/supabase';
import { getLegalDocumentDisplayNumber, resolveSbzDispatchMethod, SBZ_OWN_MEANS_DISPATCH_METHOD } from '../../utils/legalDocuments';
import type { DeliveryStatusResult } from '../../features/legal/deliveryStatus';
import { PACKAGING_TYPES, TRANSPORT_TYPES, type DeliveryOutcome } from '../../features/legal/deliveryActions';
import { Button, IconButton } from '../ui/kit';
import { PickerModal } from './issue/PickerModal';
import { fieldLabelClass, inputBaseClass } from './issue/ui';

const toneClass: Record<DeliveryStatusResult['tone'], string> = {
  slate: 'border-slate-200 bg-slate-50 text-slate-800',
  sky: 'border-sky-200 bg-sky-50 text-sky-900',
  emerald: 'border-emerald-200 bg-emerald-50 text-emerald-900',
  amber: 'border-amber-200 bg-amber-50 text-amber-900',
  red: 'border-red-200 bg-red-50 text-red-800',
};

const formatTimestamp = (value?: string | null) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('el-GR', { timeZone: 'Europe/Athens', dateStyle: 'short', timeStyle: 'short' });
};

type StatusResponse = DeliveryStatusResult & { environment?: 'dev' | 'prod'; checkedAt?: string };
type PendingAction =
  | { kind: 'start'; vehicleNumber: string; transportType: number; isReturn?: boolean }
  | { kind: 'deliver'; outcome: DeliveryOutcome; withoutRecipient: boolean; packaging: Array<{ type: number; quantity: number; title?: string }> }
  | { kind: 'return' }
  | { kind: 'receive' }
  | { kind: 'reject'; reason: string };

const ActionCard = ({ icon: Icon, title, detail, tone = 'emerald', onClick, disabled }: { icon: typeof Play; title: string; detail: string; tone?: 'emerald' | 'amber' | 'red' | 'sky'; onClick: () => void; disabled?: boolean }) => {
  const tones = {
    emerald: 'text-emerald-700',
    sky: 'text-sky-700',
    amber: 'text-amber-700',
    red: 'text-red-700',
  };
  return (
    <button type="button" onClick={onClick} disabled={disabled} className="flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-white p-3.5 text-left transition-colors hover:border-slate-300 hover:bg-slate-50 disabled:opacity-50">
      <Icon size={20} className={`shrink-0 ${tones[tone]}`} aria-hidden />
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-slate-900">{title}</span>
        <span className="block text-xs leading-snug text-slate-500">{detail}</span>
      </span>
    </button>
  );
};

/**
 * Live lifecycle of a Ψηφιακό Δελτίο Αποστολής (myDATA GetDeliveryNoteStatus) and the next step
 * for it: our own vehicle starts / delivers / returns; a scanned note of a supplier is received or
 * rejected. Every step asks for a last confirmation, because myDATA events cannot be undone.
 */
export default function DeliveryStatusModal({
  document,
  qrUrl,
  onClose,
}: {
  document?: LegalDocument | null;
  qrUrl?: string | null;
  onClose: () => void;
}) {
  const [loading, setLoading] = useState(true);
  const [result, setResult] = useState<StatusResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'emerald' | 'red'; text: string } | null>(null);

  const own = Boolean(document);
  const ownMeans = own && resolveSbzDispatchMethod(document!.delivery) === SBZ_OWN_MEANS_DISPATCH_METHOD;
  const defaultVehicle = String(document?.delivery?.vehicle_number || document?.delivery?.carrier_vehicle_number || '').trim();

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setResult(await api.getLegalDeliveryStatus(document ? { documentId: document.id } : { qrUrl: qrUrl || '' }));
    } catch (loadError: any) {
      setResult(null);
      setError(loadError?.message || 'Η ανάκτηση κατάστασης απέτυχε.');
    } finally {
      setLoading(false);
    }
  }, [document, qrUrl]);

  useEffect(() => { void load(); }, [load]);

  const status = result?.statusCode || null;
  const hadPartial = useMemo(() => (result?.events || []).some((event) => /μερική/.test(event.detail || '')), [result]);
  const environment = result?.environment || (document?.environment === 'dev' ? 'dev' : 'prod');
  const envLabel = environment === 'dev' ? 'Δοκιμές' : 'Παραγωγή';

  const send = async () => {
    if (!pending) return;
    setSending(true);
    setNotice(null);
    try {
      const base = document ? { documentId: document.id } : { qrUrl };
      const payload = pending.kind === 'start'
        ? { ...base, action: 'start', vehicleNumber: pending.vehicleNumber, transportType: pending.transportType }
        : pending.kind === 'deliver'
          ? { ...base, action: 'deliver', outcome: pending.outcome, deliveredWithoutRecipient: pending.withoutRecipient, packaging: pending.packaging }
          : pending.kind === 'reject'
            ? { ...base, action: 'reject', reason: pending.reason }
            : { ...base, action: pending.kind };
      const response = await api.sendLegalDeliveryAction(payload);
      setNotice({ tone: 'emerald', text: `Καταχωρήθηκε στη myDATA${response.eventMark ? ` · ΜΑΡΚ γεγονότος ${response.eventMark}` : ''}.` });
      setPending(null);
      if (response.status?.ok) setResult({ ...response.status, environment: response.environment, checkedAt: new Date().toISOString() });
      else void load();
    } catch (sendError: any) {
      setNotice({ tone: 'red', text: sendError?.message || 'Η ενέργεια δεν ολοκληρώθηκε.' });
    } finally {
      setSending(false);
    }
  };

  const pendingSummary = (action: PendingAction): string => {
    if (action.kind === 'start') return `${action.isReturn ? 'Έναρξη επιστροφής' : 'Έναρξη διακίνησης'} με όχημα ${action.vehicleNumber || '—'} (${TRANSPORT_TYPES.find((type) => type.value === action.transportType)?.label || ''}).`;
    if (action.kind === 'deliver') {
      const what = action.outcome === 'FULL' ? 'Πλήρης παράδοση' : action.outcome === 'PARTIAL' ? 'Μερική παράδοση' : 'Αποτυχία παράδοσης';
      return `${what}${action.withoutRecipient ? ' χωρίς παρουσία παραλήπτη' : ''}.`;
    }
    if (action.kind === 'return') return 'Επιβεβαίωση ότι το εμπόρευμα επέστρεψε σε εμάς. Η διακίνηση ολοκληρώνεται.';
    if (action.kind === 'receive') return 'Επιβεβαίωση ότι παραλάβαμε το εμπόρευμα πλήρως.';
    return `Ολική απόρριψη του δελτίου${action.reason ? ` · αιτία: ${action.reason}` : ''}.`;
  };

  const renderActions = () => {
    if (!result?.ok) return null;
    const cards: React.ReactNode[] = [];
    if (own) {
      if (status === '1' && ownMeans) {
        cards.push(<ActionCard key="start" icon={Play} title="Έναρξη διακίνησης" detail="Πριν φύγει το όχημα. Δηλώνει τη φόρτωση στη myDATA." onClick={() => setPending({ kind: 'start', vehicleNumber: defaultVehicle, transportType: 2 })} />);
      }
      if (status === '3' && ownMeans) {
        cards.push(<ActionCard key="full" icon={PackageCheck} title="Παραδόθηκε όλο" detail="Το εμπόρευμα παραδόθηκε πλήρως στον παραλήπτη." onClick={() => setPending({ kind: 'deliver', outcome: 'FULL', withoutRecipient: false, packaging: [] })} />);
        cards.push(<ActionCard key="partial" icon={PackageMinus} tone="amber" title="Μερική παράδοση" detail="Παραδόθηκε μέρος· δηλώστε τις συσκευασίες." onClick={() => setPending({ kind: 'deliver', outcome: 'PARTIAL', withoutRecipient: false, packaging: [{ type: 2, quantity: 1 }] })} />);
        cards.push(<ActionCard key="none" icon={PackageX} tone="red" title="Δεν παραδόθηκε" detail="Αποτυχία παράδοσης· το εμπόρευμα επιστρέφει." onClick={() => setPending({ kind: 'deliver', outcome: 'NONE', withoutRecipient: false, packaging: [] })} />);
      }
      const returnable = status === '4' || status === '7' || status === '9' || (status === '5' && hadPartial);
      if (returnable && ownMeans && status !== '9') {
        cards.push(<ActionCard key="return-start" icon={Truck} tone="sky" title="Έναρξη επιστροφής" detail="Το όχημά μας φέρνει πίσω το εμπόρευμα." onClick={() => setPending({ kind: 'start', vehicleNumber: defaultVehicle, transportType: 2, isReturn: true })} />);
      }
      if (returnable) {
        cards.push(<ActionCard key="return" icon={RotateCcw} tone="sky" title="Επιβεβαίωση επιστροφής" detail="Το εμπόρευμα γύρισε σε εμάς· ολοκληρώνει τη διακίνηση." onClick={() => setPending({ kind: 'return' })} />);
      }
    } else if (['1', '3', '5'].includes(status || '')) {
      if (status !== '1') cards.push(<ActionCard key="receive" icon={ThumbsUp} title="Επιβεβαίωση παραλαβής" detail="Παραλάβαμε όλο το εμπόρευμα." onClick={() => setPending({ kind: 'receive' })} />);
      cards.push(<ActionCard key="reject" icon={Ban} tone="red" title="Απόρριψη" detail="Ολική απόρριψη (π.χ. λάθος παραλήπτης ή εμπόρευμα)." onClick={() => setPending({ kind: 'reject', reason: '' })} />);
    }

    if (cards.length === 0) {
      const info = own && !ownMeans && status === '1'
        ? 'Την έναρξη τη δηλώνει ο μεταφορέας όταν σκανάρει το QR «Διακίνηση». Εδώ θα φαίνεται η πρόοδος.'
        : own && !ownMeans && (status === '3' || status === '5')
          ? 'Ο μεταφορέας δηλώνει την παράδοση και ο παραλήπτης την επιβεβαιώνει.'
          : own && status === '5' ? 'Η παράδοση δηλώθηκε. Απομένει ο παραλήπτης να επιβεβαιώσει την παραλαβή από τη δική του εφαρμογή· τότε η διακίνηση ολοκληρώνεται αυτόματα.'
          : status === '9' ? 'Το εμπόρευμα επιστρέφει. Όταν φτάσει, πατήστε «Επιβεβαίωση επιστροφής».'
          : status === '8' ? 'Η διακίνηση ολοκληρώθηκε. Δεν απαιτείται άλλη ενέργεια.'
            : status === '2' ? 'Το δελτίο έχει ακυρωθεί.'
              : 'Δεν υπάρχει διαθέσιμη ενέργεια σε αυτή την κατάσταση.';
      return <p className="text-sm leading-6 text-slate-700">{info}</p>;
    }
    return <div className="grid gap-2 sm:grid-cols-2">{cards}</div>;
  };

  const renderPending = (action: PendingAction) => (
    <div className="space-y-4 rounded-xl border border-slate-300 p-4">
      <Button variant="quiet" size="sm" icon={ArrowLeft} onClick={() => setPending(null)} className="-ml-2 max-sm:h-11">Πίσω</Button>
      {action.kind === 'start' && (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className={fieldLabelClass}>Αρ. κυκλοφορίας</span>
            <input value={action.vehicleNumber} onChange={(event) => setPending({ ...action, vehicleNumber: event.target.value.toLocaleUpperCase('el-GR') })} placeholder="π.χ. ΙΚΑ 1234" className={inputBaseClass} autoFocus />
          </label>
          <label className="block">
            <span className={fieldLabelClass}>Μεταφορικό μέσο</span>
            <select value={action.transportType} onChange={(event) => setPending({ ...action, transportType: Number(event.target.value) })} className={inputBaseClass}>
              {TRANSPORT_TYPES.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
            </select>
          </label>
        </div>
      )}
      {action.kind === 'deliver' && (
        <div className="space-y-3">
          {action.outcome === 'PARTIAL' && (
            <div className="space-y-2">
              <span className={fieldLabelClass}>Συσκευασίες που παραδόθηκαν</span>
              {action.packaging.map((item, index) => (
                <div key={index} className="flex items-center gap-2">
                  <select value={item.type} onChange={(event) => setPending({ ...action, packaging: action.packaging.map((row, i) => i === index ? { ...row, type: Number(event.target.value) } : row) })} className={inputBaseClass}>
                    {PACKAGING_TYPES.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
                  </select>
                  <input type="number" min={1} value={item.quantity} onChange={(event) => setPending({ ...action, packaging: action.packaging.map((row, i) => i === index ? { ...row, quantity: Number(event.target.value) || 0 } : row) })} className={`${inputBaseClass} max-w-24`} aria-label="Πλήθος" />
                  {action.packaging.length > 1 && <IconButton icon={Trash2} label="Αφαίρεση" danger onClick={() => setPending({ ...action, packaging: action.packaging.filter((_, i) => i !== index) })} />}
                </div>
              ))}
              <Button size="sm" icon={Plus} className="max-sm:h-11" onClick={() => setPending({ ...action, packaging: [...action.packaging, { type: 2, quantity: 1 }] })}>Προσθήκη συσκευασίας</Button>
            </div>
          )}
          {action.outcome !== 'NONE' && (
            <label className="inline-flex min-h-11 cursor-pointer items-center gap-2.5 text-sm text-slate-700 sm:min-h-0">
              <input type="checkbox" className="h-4 w-4 shrink-0 accent-ink" checked={action.withoutRecipient} onChange={(event) => setPending({ ...action, withoutRecipient: event.target.checked })} />
              Παράδοση χωρίς την παρουσία του παραλήπτη
            </label>
          )}
        </div>
      )}
      {action.kind === 'reject' && (
        <label className="block">
          <span className={fieldLabelClass}>Αιτία (προαιρετικά)</span>
          <input value={action.reason} onChange={(event) => setPending({ ...action, reason: event.target.value })} placeholder="π.χ. λάθος εμπόρευμα" className={inputBaseClass} autoFocus />
        </label>
      )}
      <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-3 text-sm font-medium leading-6 text-amber-950">
        <AlertTriangle size={16} className="mt-1 shrink-0 text-amber-700" />
        <span>{pendingSummary(action)} Θα δηλωθεί στη myDATA ({envLabel}) και δεν αναιρείται.</span>
      </div>
      <button
        type="button"
        onClick={() => void send()}
        disabled={sending || (action.kind === 'start' && !action.vehicleNumber.trim() && action.transportType !== 7)}
        className={`inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold text-white transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${action.kind === 'reject' || (action.kind === 'deliver' && action.outcome === 'NONE') ? 'bg-red-700 hover:bg-red-800' : 'bg-laurel-600 hover:bg-laurel-700'}`}
      >
        {sending ? <Spinner size={16} /> : <CheckCircle2 size={16} />} Επιβεβαίωση και αποστολή
      </button>
    </div>
  );

  return (
    <PickerModal
      title={own ? 'Διακίνηση' : 'Παραλαβή εμπορεύματος'}
      subtitle={own
        ? `${getLegalDocumentDisplayNumber(document!)} · ΜΑΡΚ ${document!.aade_mark || '—'} · ${envLabel}`
        : `Δελτίο τρίτου από σκανάρισμα QR · ${envLabel}`}
      onClose={onClose}
      footer={(
        <>
          <span className="mr-auto text-xs text-slate-500">Απευθείας από τη myDATA{result?.checkedAt ? ` · ${formatTimestamp(result.checkedAt)}` : ''}</span>
          <Button size="sm" className="max-sm:h-11" onClick={() => void load()} disabled={loading}>
            {loading ? <Spinner size={14} /> : <RefreshCw size={14} />} Ανανέωση
          </Button>
        </>
      )}
    >
      {loading && !result ? (
        <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-600"><Spinner size={16} /> Ερώτηση στη myDATA…</div>
      ) : error ? (
        <div role="alert" className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">{error}</div>
      ) : result ? (
        <div className="space-y-5">
          <div className={`flex items-center gap-3 rounded-xl border px-4 py-3 ${toneClass[result.tone]}`}>
            <Truck size={20} className="shrink-0" />
            <div className="min-w-0">
              <div className="text-base font-semibold">{result.statusLabel}</div>
              {result.dispatchTimestamp ? <div className="text-sm">Έναρξη διακίνησης: {formatTimestamp(result.dispatchTimestamp)}</div> : null}
            </div>
          </div>

          {notice ? (
            <div role="status" className={`rounded-xl border px-3.5 py-2.5 text-sm font-semibold ${notice.tone === 'emerald' ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-red-200 bg-red-50 text-red-800'}`}>{notice.text}</div>
          ) : null}

          <section>
            <h3 className="mb-2 text-sm font-semibold text-slate-900">Επόμενο βήμα</h3>
            {pending ? renderPending(pending) : renderActions()}
          </section>

          <section>
            <h3 className="mb-2 text-sm font-semibold text-slate-900">Ιστορικό</h3>
            {result.events.length === 0 ? (
              <p className="py-3 text-sm text-slate-500">Δεν έχει καταγραφεί ακόμα γεγονός.</p>
            ) : (
              <ol className="divide-y divide-slate-100">
                {result.events.map((event, index) => (
                  <li key={`${event.type}-${event.at}-${index}`} className="flex gap-3 py-2.5">
                    {index === result.events.length - 1 ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-600" /> : <CircleDot size={16} className="mt-0.5 shrink-0 text-slate-400" />}
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-slate-900">{event.label}</div>
                      <div className="text-xs text-slate-500">
                        {[formatTimestamp(event.at), event.actorVat ? `από ΑΦΜ ${event.actorVat}` : null, event.detail].filter(Boolean).join(' · ')}
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>
          {result.errors.length > 0 ? <p className="text-sm font-medium text-amber-800">{result.errors.join(' · ')}</p> : null}
        </div>
      ) : null}
    </PickerModal>
  );
}
