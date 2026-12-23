import Spinner from '../ui/Spinner';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import ReactDOM from 'react-dom';
import {
  AlertTriangle,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  FileChartColumn,
  FileDown,
  ListChecks,
  PackageSearch,
} from 'lucide-react';
import type { LegalArchiveRecord } from '../../types';
import {
  buildLegalFinancialReport,
  DEFAULT_LEGAL_REPORT_TYPES,
  getLegalReportQuickPeriods,
  getLegalReportType,
  isSameLegalReportPeriod,
  LEGAL_REPORT_MONTHS_SHORT,
  LEGAL_REPORT_QUARTERS,
  LEGAL_REPORT_STATUSES,
  LEGAL_REPORT_TYPES,
  narrowLegalReportRecords,
  resolveLegalReportPeriod,
  selectLegalReportRecords,
  type LegalReportPeriod,
  type LegalReportSort,
  type LegalReportStatus,
  type LegalReportType,
} from '../../features/legal/financialReport';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import { useRestartBlocker } from '../../hooks/useRestartBlocker';
import { formatCount, formatNumber } from '../../utils/numberFormat';
import EmptyState from '../ui/EmptyState';
import { Button, DIALOG, DialogFooter, DialogHeader, IconButton, MetricStrip, OVERLAY, SearchField, SegmentedControl } from '../ui/kit';
import { fieldLabelClass, inputBaseClass } from './issue/ui';
import { formatPrintMoney } from './legalPrintShared';
import { printLegalFinancialReport } from './printLegalFinancialReport';

const ALL_TYPES = LEGAL_REPORT_TYPES.map((type) => type.id);

const typeDotClass: Record<LegalReportType, string> = {
  invoice: 'bg-slate-800',
  service_invoice: 'bg-slate-500',
  invoice_delivery: 'bg-laurel-500',
  credit: 'bg-red-600',
  delivery_note: 'bg-sky-600',
  proforma: 'bg-violet-500',
};

const sortOptions: Array<{ value: LegalReportSort; label: string }> = [
  { value: 'date', label: 'Ημερομηνία' },
  { value: 'customer', label: 'Πελάτης' },
  { value: 'type', label: 'Τύπος' },
];

const toggled = <T,>(current: ReadonlySet<T>, value: T) => {
  const next = new Set(current);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
};

const pillClass = (active: boolean, muted = false) => `min-h-10 rounded-lg border px-2 py-1 text-xs font-semibold transition-colors sm:min-h-8 ${
  active
    ? 'border-laurel-300 bg-laurel-100 text-laurel-800'
    : `border-slate-200 bg-white hover:border-slate-300 hover:text-slate-900 ${muted ? 'text-slate-400' : 'text-slate-700'}`
}`;

function SectionLabel({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mb-2 flex items-center justify-between gap-2">
      <h3 className="text-sm font-semibold text-slate-900">{children}</h3>
      {action}
    </div>
  );
}

interface LegalFinancialReportModalProps {
  records: LegalArchiveRecord[];
  /** Rows ticked in the archive. Empty opens the report on this month instead. */
  initialKeys: string[];
  onClose: () => void;
}

export default function LegalFinancialReportModal({ records, initialKeys, onClose }: LegalFinancialReportModalProps) {
  const quickPeriods = useMemo(() => getLegalReportQuickPeriods(), []);
  const [manualKeys, setManualKeys] = useState<ReadonlySet<string> | null>(
    () => (initialKeys.length ? new Set(initialKeys) : null),
  );
  const [period, setPeriod] = useState<LegalReportPeriod>(quickPeriods[0].period);
  const [viewYear, setViewYear] = useState(() => new Date().getFullYear());
  const [types, setTypes] = useState<ReadonlySet<LegalReportType>>(
    () => new Set(initialKeys.length ? ALL_TYPES : DEFAULT_LEGAL_REPORT_TYPES),
  );
  const [statuses, setStatuses] = useState<ReadonlySet<LegalReportStatus>>(() => new Set<LegalReportStatus>(['issued']));
  const [customerQuery, setCustomerQuery] = useState('');
  const [sort, setSort] = useState<LegalReportSort>('date');
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(() => new Set());
  const [printing, setPrinting] = useState(false);
  const [printError, setPrintError] = useState('');
  const selectAllRef = useRef<HTMLInputElement>(null);

  useRestartBlocker({ label: 'Εκτύπωση σε εξέλιξη', busy: printing });

  useEscapeToClose(onClose);

  const manualRecords = useMemo(
    () => (manualKeys ? records.filter((record) => manualKeys.has(record.key)) : null),
    [records, manualKeys],
  );

  const choosePeriod = (next: LegalReportPeriod) => {
    setPeriod(next);
    setExcluded(new Set());
    if (next.kind === 'month' || next.kind === 'quarter' || next.kind === 'year') setViewYear(next.year);
  };

  const leaveManualMode = () => {
    setManualKeys(null);
    setTypes(new Set(DEFAULT_LEGAL_REPORT_TYPES));
    setExcluded(new Set());
  };

  const candidates = useMemo(
    () => (manualRecords
      ? narrowLegalReportRecords(manualRecords, types, customerQuery)
      : selectLegalReportRecords(records, { period, types, statuses, customerQuery })),
    [manualRecords, records, period, types, statuses, customerQuery],
  );

  const typeCounts = useMemo(() => {
    const everyType = new Set(ALL_TYPES);
    const pool = manualRecords
      ? narrowLegalReportRecords(manualRecords, everyType, customerQuery)
      : selectLegalReportRecords(records, { period, types: everyType, statuses, customerQuery });
    return pool.reduce<Partial<Record<LegalReportType, number>>>((counts, record) => {
      const type = getLegalReportType(record);
      counts[type] = (counts[type] || 0) + 1;
      return counts;
    }, {});
  }, [manualRecords, records, period, statuses, customerQuery]);

  const statusCounts = useMemo(() => {
    const counts: Partial<Record<LegalReportStatus, number>> = {};
    LEGAL_REPORT_STATUSES.forEach(({ id }) => {
      counts[id] = selectLegalReportRecords(records, {
        period, types, statuses: new Set([id]), customerQuery,
      }).length;
    });
    return counts;
  }, [records, period, types, customerQuery]);

  const monthCounts = useMemo(() => {
    const counts = Array.from({ length: 12 }, () => 0);
    selectLegalReportRecords(records, {
      period: { kind: 'year', year: viewYear }, types, statuses, customerQuery,
    }).forEach((record) => {
      counts[Number(record.document.issue_date.slice(5, 7)) - 1] += 1;
    });
    return counts;
  }, [records, viewYear, types, statuses, customerQuery]);

  const periodLabel = useMemo(() => {
    if (!manualRecords) return resolveLegalReportPeriod(period)?.label || 'Όλες οι ημερομηνίες';
    const dates = manualRecords.map((record) => record.document.issue_date.slice(0, 10)).sort();
    if (!dates.length) return 'Επιλεγμένα παραστατικά';
    const format = (value: string) => value.split('-').reverse().join('/');
    const first = format(dates[0]);
    const last = format(dates[dates.length - 1]);
    return first === last ? `Επιλεγμένα · ${first}` : `Επιλεγμένα · ${first} – ${last}`;
  }, [manualRecords, period]);

  const filterSummary = useMemo(() => {
    const parts = [
      types.size === ALL_TYPES.length
        ? 'Όλοι οι τύποι'
        : LEGAL_REPORT_TYPES.filter((type) => types.has(type.id)).map((type) => type.label).join(', '),
    ];
    if (!manualRecords) {
      parts.push(LEGAL_REPORT_STATUSES.filter((status) => statuses.has(status.id)).map((status) => status.label).join(', '));
    }
    if (customerQuery.trim()) parts.push(`Πελάτης: ${customerQuery.trim()}`);
    return parts.filter(Boolean).join(' · ');
  }, [types, statuses, customerQuery, manualRecords]);

  const listRows = useMemo(
    () => buildLegalFinancialReport({ records: candidates, periodLabel, sort }).rows,
    [candidates, periodLabel, sort],
  );
  const report = useMemo(
    () => buildLegalFinancialReport({
      records: candidates.filter((record) => !excluded.has(record.key)),
      periodLabel,
      filterSummary,
      sort,
    }),
    [candidates, excluded, periodLabel, filterSummary, sort],
  );

  const includedCount = report.rows.length;
  const allIncluded = listRows.length > 0 && includedCount === listRows.length;
  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = includedCount > 0 && !allIncluded;
  }, [includedCount, allIncluded]);

  const customRange = period.kind === 'custom' ? period : null;
  const customRangeInvalid = !!customRange?.from && !!customRange.to && customRange.from > customRange.to;

  const handlePrint = async () => {
    setPrinting(true);
    setPrintError('');
    try {
      await printLegalFinancialReport(report);
    } catch (error) {
      setPrintError(error instanceof Error ? error.message : 'Η δημιουργία του PDF απέτυχε.');
    } finally {
      setPrinting(false);
    }
  };

  return ReactDOM.createPortal(
    <div
      className={`fixed inset-0 z-700 flex items-center justify-center sm:p-4 ${OVERLAY}`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="legal-financial-report-title"
        className={`${DIALOG} h-dvh w-full max-w-6xl max-sm:max-h-dvh max-sm:rounded-none sm:h-[92vh]`}
      >
        <DialogHeader titleId="legal-financial-report-title" icon={FileChartColumn} title="Οικονομική αναφορά" description={periodLabel} onClose={onClose} />

        <div className="min-h-0 flex-1 overflow-y-auto lg:grid lg:grid-cols-[350px_minmax(0,1fr)] lg:overflow-hidden">
          <aside className="space-y-6 border-b border-slate-200 bg-slate-50 p-4 lg:overflow-y-auto lg:border-b-0 lg:border-r">
            {manualRecords ? (
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <ListChecks size={16} /> {formatNumber(manualRecords.length)} επιλεγμένα από το αρχείο
                </div>
                <p className="mt-1 text-xs leading-5 text-slate-600">
                  Η αναφορά περιλαμβάνει όσα σημειώσατε στη λίστα.
                </p>
                <Button size="sm" icon={CalendarDays} onClick={leaveManualMode} className="mt-3 max-sm:h-11">Επιλογή με βάση την περίοδο</Button>
              </div>
            ) : (
              <section>
                <SectionLabel>Περίοδος</SectionLabel>
                <div className="grid grid-cols-2 gap-1.5">
                  {quickPeriods.map((quick) => (
                    <button key={quick.id} type="button" aria-pressed={isSameLegalReportPeriod(period, quick.period)} onClick={() => choosePeriod(quick.period)} className={pillClass(isSameLegalReportPeriod(period, quick.period))}>
                      {quick.label}
                    </button>
                  ))}
                </div>

                <div className="mt-3 border-t border-slate-200 pt-2">
                  <div className="flex items-center justify-between">
                    <IconButton icon={ChevronLeft} label="Προηγούμενο έτος" size="sm" onClick={() => setViewYear((year) => year - 1)} />
                    <button type="button" aria-pressed={period.kind === 'year' && period.year === viewYear} onClick={() => choosePeriod({ kind: 'year', year: viewYear })} className={`min-h-8 rounded-lg px-3 text-sm font-semibold transition-colors ${period.kind === 'year' && period.year === viewYear ? 'bg-laurel-600 text-white' : 'text-slate-800 hover:bg-slate-200/60'}`}>
                      {viewYear}
                    </button>
                    <IconButton icon={ChevronRight} label="Επόμενο έτος" size="sm" onClick={() => setViewYear((year) => year + 1)} />
                  </div>
                  <div className="mt-2 grid grid-cols-4 gap-1">
                    {LEGAL_REPORT_QUARTERS.map((label, index) => {
                      const active = period.kind === 'quarter' && period.year === viewYear && period.quarter === index + 1;
                      return (
                        <button key={label} type="button" aria-pressed={active} title={`${label} τρίμηνο ${viewYear}`} onClick={() => choosePeriod({ kind: 'quarter', year: viewYear, quarter: index + 1 })} className={pillClass(active)}>
                          {label} τριμ.
                        </button>
                      );
                    })}
                  </div>
                  <div className="mt-1 grid grid-cols-4 gap-1">
                    {LEGAL_REPORT_MONTHS_SHORT.map((label, month) => {
                      const active = period.kind === 'month' && period.year === viewYear && period.month === month;
                      return (
                        <button
                          key={label}
                          type="button"
                          aria-pressed={active}
                          title={`${formatCount(monthCounts[month], 'παραστατικό', 'παραστατικά')}`}
                          onClick={() => choosePeriod({ kind: 'month', year: viewYear, month })}
                          className={pillClass(active, monthCounts[month] === 0)}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="mt-2 grid grid-cols-2 gap-1.5">
                  <button type="button" aria-pressed={period.kind === 'custom'} onClick={() => choosePeriod({ kind: 'custom', from: '', to: '' })} className={pillClass(period.kind === 'custom')}>
                    Προσαρμοσμένο εύρος
                  </button>
                  <button type="button" aria-pressed={period.kind === 'all'} onClick={() => choosePeriod({ kind: 'all' })} className={pillClass(period.kind === 'all')}>
                    Όλες οι ημερομηνίες
                  </button>
                </div>
                {customRange && (
                  <div className="mt-2 grid grid-cols-2 gap-1.5">
                    <label className="block">
                      <span className={fieldLabelClass}>Από</span>
                      <input type="date" value={customRange.from} onChange={(event) => choosePeriod({ ...customRange, from: event.target.value })} className={inputBaseClass} />
                    </label>
                    <label className="block">
                      <span className={fieldLabelClass}>Έως</span>
                      <input type="date" value={customRange.to} onChange={(event) => choosePeriod({ ...customRange, to: event.target.value })} className={inputBaseClass} />
                    </label>
                    {customRangeInvalid && <p className="col-span-2 text-xs font-semibold text-red-700">Η αρχική ημερομηνία είναι μετά την τελική.</p>}
                  </div>
                )}
              </section>
            )}

            <section>
              <SectionLabel
                action={(
                  <div className="flex gap-1 text-xs font-semibold text-slate-600 [&>button]:min-h-10 [&>button]:rounded-lg [&>button]:px-2 [&>button]:hover:bg-slate-200/60 [&>button]:hover:text-slate-900 sm:[&>button]:min-h-7">
                    <button type="button" onClick={() => setTypes(new Set(DEFAULT_LEGAL_REPORT_TYPES))}>Έσοδα</button>
                    <button type="button" onClick={() => setTypes(new Set(ALL_TYPES))}>Όλοι</button>
                  </div>
                )}
              >
                Τύποι παραστατικών
              </SectionLabel>
              <div>
                {LEGAL_REPORT_TYPES.map((type) => (
                  <label key={type.id} className={`-mx-2 flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-2 text-sm transition-colors hover:bg-slate-200/50 sm:min-h-8 ${types.has(type.id) ? 'font-medium text-slate-900' : 'text-slate-500'}`}>
                    <input type="checkbox" checked={types.has(type.id)} onChange={() => setTypes((current) => toggled(current, type.id))} className="h-4 w-4 shrink-0 accent-ink" />
                    <span className={`h-2 w-2 shrink-0 rounded-full ${typeDotClass[type.id]}`} />
                    <span className="min-w-0 flex-1 truncate">{type.label}</span>
                    <span className="text-xs font-medium tabular-nums text-slate-500">{formatNumber(typeCounts[type.id] || 0)}</span>
                  </label>
                ))}
              </div>
            </section>

            {!manualRecords && (
              <section>
                <SectionLabel>Κατάσταση</SectionLabel>
                <div className="grid grid-cols-3 gap-1.5">
                  {LEGAL_REPORT_STATUSES.map((status) => (
                    <button key={status.id} type="button" aria-pressed={statuses.has(status.id)} onClick={() => setStatuses((current) => toggled(current, status.id))} className={pillClass(statuses.has(status.id))}>
                      {status.label} ({formatNumber(statusCounts[status.id] || 0)})
                    </button>
                  ))}
                </div>
              </section>
            )}

            <section>
              <SectionLabel>Πελάτης</SectionLabel>
              <SearchField value={customerQuery} onChange={setCustomerQuery} label="Φίλτρο πελάτη" placeholder="Όνομα ή ΑΦΜ (προαιρετικό)" className="max-sm:h-12 max-sm:[&_input]:text-base" />
            </section>
          </aside>

          <section className="flex min-h-0 flex-col">
            <MetricStrip
              label="Σύνολα αναφοράς"
              className="shrink-0 rounded-none border-x-0 border-t-0"
              items={[
                { id: 'count', label: 'Παραστατικά', value: formatNumber(report.totals.count) },
                { id: 'net', label: 'Καθαρό σύνολο', value: formatPrintMoney(report.totals.net) },
                { id: 'vat', label: 'ΦΠΑ', value: formatPrintMoney(report.totals.vat) },
                { id: 'gross', label: 'Γενικό σύνολο', value: formatPrintMoney(report.totals.gross) },
              ]}
            />

            {(report.mixesNonRevenue || report.uncountedCount > 0) && (
              <div className="space-y-1 border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-sm font-medium text-amber-950">
                {report.mixesNonRevenue && (
                  <p className="flex items-start gap-1.5"><AlertTriangle size={14} className="mt-0.5 shrink-0" /> Δελτία αποστολής ή προτιμολόγια προστίθενται μαζί με τιμολόγια· η ίδια πώληση μπορεί να μετράει δύο φορές.</p>
                )}
                {report.uncountedCount > 0 && (
                  <p className="flex items-start gap-1.5"><AlertTriangle size={14} className="mt-0.5 shrink-0" /> {formatNumber(report.uncountedCount)} εγγραφές εμφανίζονται στην αναφορά αλλά δεν προστίθενται στα σύνολα (ακυρωμένα, πρόχειρα ή μετατραπέντα).</p>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-2">
              <label className="inline-flex items-center gap-2.5 text-sm font-medium text-slate-700">
                <input
                  ref={selectAllRef}
                  type="checkbox"
                  checked={allIncluded}
                  disabled={!listRows.length}
                  onChange={() => setExcluded(allIncluded ? new Set(listRows.map((row) => row.key)) : new Set())}
                  className="h-4 w-4 shrink-0 accent-ink"
                />
                {formatNumber(includedCount)} από {formatNumber(listRows.length)} στην αναφορά
              </label>
              <SegmentedControl<LegalReportSort> size="sm" label="Ταξινόμηση" value={sort} onChange={setSort} options={sortOptions} />
            </div>

            <div className="min-h-48 lg:flex-1 lg:overflow-y-auto">
              {listRows.length === 0 ? (
                <EmptyState variant="plain" icon={PackageSearch} title="Δεν βρέθηκαν παραστατικά" hint="Δοκιμάστε άλλη περίοδο ή προσθέστε τύπους παραστατικών." />
              ) : (
                <ul className="divide-y divide-slate-100">
                  {listRows.map((row) => {
                    const included = !excluded.has(row.key);
                    const amountTone = !row.counted ? 'text-slate-400 line-through' : row.gross < 0 ? 'text-red-700' : 'text-slate-900';
                    return (
                      <li key={row.key}>
                        <label className={`grid cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2.5 px-4 py-2 transition-colors hover:bg-slate-50 sm:grid-cols-[auto_minmax(0,1fr)_88px_58px_78px_92px] ${included ? '' : 'opacity-50'}`}>
                          <input type="checkbox" checked={included} onChange={() => setExcluded((current) => toggled(current, row.key))} aria-label={`Συμπερίληψη ${row.number}`} className="h-4 w-4 shrink-0 accent-ink" />
                          <span className="min-w-0">
                            <span className="flex min-w-0 items-center gap-1.5">
                              <span className={`h-2 w-2 shrink-0 rounded-full ${typeDotClass[row.type]}`} title={row.typeLabel} />
                              <span className="whitespace-nowrap font-mono text-sm font-semibold text-slate-900">{row.number}</span>
                              <span className="whitespace-nowrap text-xs text-slate-500">{row.issueDate.slice(0, 10).split('-').reverse().join('/')}</span>
                            </span>
                            <span className="block truncate text-xs text-slate-600">
                              {row.customerName}
                              {row.note && <span className="ml-1.5 font-semibold text-amber-700">· {row.note}</span>}
                            </span>
                          </span>
                          <span className={`hidden whitespace-nowrap text-right text-xs tabular-nums sm:block ${amountTone}`}>{formatPrintMoney(row.net)}</span>
                          <span className="hidden whitespace-nowrap text-right text-xs text-slate-500 sm:block">{row.rateLabel}</span>
                          <span className={`hidden whitespace-nowrap text-right text-xs tabular-nums sm:block ${amountTone}`}>{formatPrintMoney(row.vat)}</span>
                          <span className={`whitespace-nowrap text-right text-sm font-semibold tabular-nums ${amountTone}`}>{formatPrintMoney(row.gross)}</span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </section>
        </div>

        <DialogFooter>
          <p role={printError ? 'alert' : undefined} className={`mr-auto min-w-0 text-xs ${printError ? 'font-semibold text-red-700' : 'text-slate-500'}`}>
            {printError || 'Στο παράθυρο εκτύπωσης επιλέξτε «Αποθήκευση ως PDF».'}
          </p>
          <Button onClick={onClose} className="max-sm:h-12">Κλείσιμο</Button>
          <Button variant="primary" icon={printing ? undefined : FileDown} onClick={() => void handlePrint()} disabled={includedCount === 0 || printing} className="max-sm:h-12">
            {printing ? <Spinner size={16} /> : null}
            Δημιουργία PDF
          </Button>
        </DialogFooter>
      </div>
    </div>,
    document.body,
  );
}
