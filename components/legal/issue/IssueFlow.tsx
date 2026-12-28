import Spinner from '../../ui/Spinner';
import React, { useEffect, useRef } from 'react';
import { AlertTriangle, Archive, ArrowRight, BadgeCheck, ClipboardCheck, Edit3, Hourglass, Plus, Printer, RefreshCw, ShieldCheck, XCircle } from 'lucide-react';
import type { LegalDocument } from '../../../types';
import { getLegalDocumentDisplayNumber, getLegalDocumentKindLabel } from '../../../utils/legalDocuments';
import { SBZ_UNKNOWN_MESSAGE } from '../../../features/legal/sbz';
import { formatNumber } from '../../../utils/numberFormat';
import { DIALOG } from '../../ui/kit';
import { ActionButton, Chip, DocumentActions, documentStatusGroupClass, iconTextToneClass } from './ui';
import { DRAFT_ISSUE_SECTION_LABEL, type DraftIssue, type DraftIssueSection } from './draftIssues';

const SECTION_ORDER: DraftIssueSection[] = ['customer', 'document', 'delivery', 'lines', 'issuer'];

/** Final check of a draft: issues grouped by where they are fixed, each one a jump to its field. */
export function IssueReviewCard({
  issues,
  editable,
  locked,
  onJump,
  actions,
  onOpenArchive,
}: {
  issues: DraftIssue[];
  editable: boolean;
  /** Text shown instead of the checks when the document is no longer editable. */
  locked?: React.ReactNode;
  onJump: (issue: DraftIssue) => void;
  actions?: React.ReactNode;
  onOpenArchive?: () => void;
}) {
  const errorCount = issues.filter((issue) => issue.severity === 'error').length;
  const warningCount = issues.length - errorCount;
  const grouped = SECTION_ORDER
    .map((section) => ({ section, items: issues.filter((issue) => issue.section === section) }))
    .filter((group) => group.items.length > 0);
  const tone = errorCount ? 'red' : warningCount ? 'amber' : 'emerald';

  return (
    <section id="legal-final-check" className="scroll-mt-6 rounded-2xl border border-slate-200 bg-white">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 sm:px-5">
        <div className="flex items-center gap-2.5">
          <ClipboardCheck size={18} className={`shrink-0 ${iconTextToneClass[tone]}`} aria-hidden />
          <div>
            <h3 className="font-display text-lg font-bold text-slate-900">Έλεγχος & έκδοση</h3>
            <p className="text-sm text-slate-500">
              {!editable
                ? 'Το παραστατικό δεν είναι πλέον πρόχειρο.'
                : errorCount
                  ? 'Διορθώστε τα σφάλματα για να ενεργοποιηθεί η έκδοση.'
                  : 'Οι υποχρεωτικοί έλεγχοι του παρόχου πέρασαν.'}
            </p>
          </div>
        </div>
        {editable && issues.length > 0 ? (
          <div className={documentStatusGroupClass}>
            {errorCount > 0 && <Chip tone="red"><XCircle size={13} /> {formatNumber(errorCount)} {errorCount === 1 ? 'σφάλμα' : 'σφάλματα'}</Chip>}
            {warningCount > 0 && <Chip tone="amber"><AlertTriangle size={13} /> {formatNumber(warningCount)} {warningCount === 1 ? 'προειδοποίηση' : 'προειδοποιήσεις'}</Chip>}
          </div>
        ) : null}
      </header>
      <div className="space-y-4 p-4 sm:p-5">
        {!editable ? (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-emerald-800">
              <ShieldCheck size={16} /> {locked || 'Κλειδωμένο παραστατικό'}
            </div>
            {onOpenArchive ? (
              <ActionButton variant="secondary" onClick={onOpenArchive}>
                <Archive size={16} /> Άνοιγμα στο Αρχείο
              </ActionButton>
            ) : null}
          </div>
        ) : issues.length === 0 ? (
          <div className="flex items-start gap-3 rounded-xl bg-emerald-50 px-4 py-3 text-emerald-900">
            <BadgeCheck size={20} className="mt-0.5 shrink-0 text-emerald-700" />
            <div>
              <div className="text-sm font-semibold">Έτοιμο για έκδοση μέσω SBZ</div>
              <div className="text-sm text-emerald-900">Η έκδοση αποστέλλει το παραστατικό στον πάροχο και του αποδίδει MARK. Μετά δεν αλλάζει· διορθώνεται μόνο με πιστωτικό.</div>
            </div>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {grouped.map(({ section, items }) => (
              <div key={section} className="min-w-0 py-3 first:pt-0 last:pb-0">
                <h4 className="mb-1 flex items-center gap-2 text-xs font-semibold text-slate-500">
                  {DRAFT_ISSUE_SECTION_LABEL[section]}
                  <span className="font-medium tabular-nums">{formatNumber(items.length)}</span>
                </h4>
                <ul>
                  {items.map((issue) => (
                    <li key={issue.id}>
                      <button
                        type="button"
                        onClick={() => onJump(issue)}
                        className="group -mx-2 flex min-h-11 w-[calc(100%+1rem)] items-start gap-2.5 rounded-lg px-2 py-2.5 text-left transition-colors hover:bg-slate-50 sm:min-h-0 sm:py-2"
                      >
                        {issue.severity === 'error'
                          ? <XCircle size={15} className="mt-0.5 shrink-0 text-red-600" />
                          : <AlertTriangle size={15} className="mt-0.5 shrink-0 text-amber-600" />}
                        <span className={`min-w-0 flex-1 text-sm font-medium leading-snug ${issue.severity === 'error' ? 'text-red-800' : 'text-amber-900'}`}>{issue.message}</span>
                        <span className="mt-0.5 inline-flex shrink-0 items-center gap-0.5 text-xs font-semibold text-slate-500 transition-colors group-hover:text-slate-900">
                          {section === 'issuer' ? 'Ρυθμίσεις' : 'Διόρθωση'} <ArrowRight size={12} />
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
        {editable && actions ? (
          <div className="space-y-3 border-t border-slate-100 pt-4">
            <DocumentActions>{actions}</DocumentActions>
            <p className="text-xs text-slate-500 sm:text-right">
              Τα αποθηκευμένα πρόχειρα βρίσκονται στο <strong className="font-semibold text-slate-700">Αρχείο → Πρόχειρα</strong>.
            </p>
          </div>
        ) : null}
      </div>
    </section>
  );
}

/** Full-width overlay while a document is being sent: blocks every other action until the provider answers. */
export function IssuingOverlay({ document }: { document: LegalDocument }) {
  return (
    <div className="fixed inset-0 z-260 flex items-center justify-center bg-slate-950/60 p-4 print:hidden" role="alertdialog" aria-modal="true" aria-live="assertive" aria-label="Έκδοση σε εξέλιξη">
      <div className={`${DIALOG} w-full max-w-md p-6 text-center`}>
        <Spinner size={34} className="mx-auto text-slate-700" />
        <div className="mt-3 font-display text-lg font-bold text-slate-900">Αποστολή στον πάροχο…</div>
        <div className="mt-1 text-sm text-slate-600">
          {getLegalDocumentKindLabel(document.document_kind, document.aade_document_type)} για {document.counterpart.name || 'πελάτη'}.
        </div>
        <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-sm font-medium text-amber-950">
          Μην κλείσετε τη σελίδα και μην πατήσετε ξανά έκδοση. Η απάντηση της myDATA έρχεται σε λίγα δευτερόλεπτα.
        </div>
      </div>
    </div>
  );
}

/** What happened after «Έκδοση»: accepted (print next), still being checked, or rejected. */
export function IssueOutcomePanel({
  document,
  onPrint,
  onOpenArchive,
  onNew,
  onReconcile,
  onReopen,
  reconciling,
}: {
  document: LegalDocument;
  onPrint: () => void;
  onOpenArchive: () => void;
  onNew: () => void;
  onReconcile: () => void;
  onReopen: () => void;
  reconciling: boolean;
}) {
  const printRef = useRef<HTMLButtonElement | null>(null);
  const accepted = document.status === 'issued';
  const failed = document.status === 'failed' || document.status === 'draft';
  useEffect(() => {
    if (accepted) printRef.current?.focus();
  }, [accepted]);

  const tone = accepted ? 'emerald' : failed ? 'red' : 'amber';
  const heroClass = accepted
    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
    : failed ? 'border-red-200 bg-red-50 text-red-700' : 'border-amber-200 bg-amber-50 text-amber-800';
  const Icon = accepted ? BadgeCheck : failed ? XCircle : Hourglass;
  const title = accepted ? 'Αποδεκτό από τη myDATA' : failed ? 'Ο πάροχος δεν δέχθηκε το παραστατικό' : 'Ελέγχεται η έκδοση';

  return (
    <section className="mx-auto max-w-3xl overflow-hidden rounded-2xl border border-slate-200 bg-white" aria-live="polite">
      <div className={`flex items-start gap-3 border-b px-5 py-5 sm:px-6 ${heroClass}`}>
        <Icon size={28} className="mt-0.5 shrink-0" aria-hidden />
        <div className="min-w-0">
          <h2 className="font-display text-xl font-bold leading-tight">{title}</h2>
          <div className="mt-1 text-sm text-slate-700">
            {getLegalDocumentKindLabel(document.document_kind, document.aade_document_type)} · <span className="font-semibold text-slate-900">{document.counterpart.name || 'Χωρίς πελάτη'}</span>
          </div>
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-b border-slate-100 px-5 py-4 sm:grid-cols-4 sm:px-6">
        {[
          ['Αριθμός', getLegalDocumentDisplayNumber(document)],
          ['MARK', document.aade_mark || '—'],
          ['Σύνολο', Number(document.totals.gross || 0).toLocaleString('el-GR', { style: 'currency', currency: 'EUR' })],
          ['Ημερομηνία', document.issue_date ? document.issue_date.slice(0, 10).split('-').reverse().join('/') : '—'],
        ].map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs text-slate-500">{label}</dt>
            <dd className="mt-0.5 break-words font-mono text-sm font-semibold text-slate-900">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="space-y-4 p-5 sm:p-6">
        {accepted ? (
          <p className="text-sm leading-relaxed text-slate-700">
            Το παραστατικό πήρε MARK και κλειδώθηκε. Εκτυπώστε το τώρα για να συνοδεύσει το εμπόρευμα. Για οποιαδήποτε διόρθωση εκδίδεται πιστωτικό από το Αρχείο.
          </p>
        ) : failed ? (
          <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">
            {document.last_error || 'Δείτε το μήνυμα του παρόχου, διορθώστε και ξαναστείλτε.'}
          </div>
        ) : (
          <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-950">
            {document.last_error || SBZ_UNKNOWN_MESSAGE}
          </div>
        )}
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          {accepted ? (
            <button
              ref={printRef}
              type="button"
              onClick={onPrint}
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-laurel-600 px-6 py-2.5 text-base font-semibold text-white transition-colors hover:bg-laurel-700 focus-visible:ring-4 focus-visible:ring-laurel-500/40"
            >
              <Printer size={18} /> Εκτύπωση
            </button>
          ) : failed ? (
            <ActionButton size="lg" onClick={onReopen}><Edit3 size={18} /> Διόρθωση και νέα αποστολή</ActionButton>
          ) : (
            <ActionButton size="lg" onClick={onReconcile} disabled={reconciling}>
              {reconciling ? <Spinner size={18} /> : <RefreshCw size={18} />} Έλεγχος κατάστασης
            </ActionButton>
          )}
          <ActionButton variant="secondary" size="lg" onClick={onOpenArchive}><Archive size={18} /> Αρχείο</ActionButton>
          <ActionButton variant="quiet" size="lg" onClick={onNew}><Plus size={18} /> Νέο παραστατικό</ActionButton>
        </div>
        <div className={`text-xs ${tone === 'amber' ? 'font-semibold text-amber-800' : 'text-slate-500'}`}>
          {accepted
            ? 'Η έκδοση ολοκληρώθηκε μία φορά. Δεν υπάρχει κουμπί νέας αποστολής για αυτό το παραστατικό.'
            : failed
              ? 'Δεν αποδόθηκε MARK. Το παραστατικό μένει στο Αρχείο ως «Χρειάζεται διόρθωση».'
              : 'Μην εκδώσετε δεύτερο παραστατικό για την ίδια συναλλαγή. Ο έλεγχος κατάστασης δεν ξαναστέλνει.'}
        </div>
      </div>
    </section>
  );
}
