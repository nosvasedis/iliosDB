import { componentFamilyLabel } from '../../features/resources/componentFamilies';
import { ComponentFamilyFilter } from '../catalog/ProductClassificationFilters';
import React, { memo, useMemo, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronLeft, ChevronRight, Download, Gem, Layers, Package, Puzzle, X, type LucideIcon } from 'lucide-react';
import type { ResourceKind, ResourceQuantities, ResourceQuantityRow } from '../../features/finance/resourceQuantities';
import { formatNumber } from '../../utils/numberFormat';
import SkuColorizedText from '../SkuColorizedText';
import EmptyState from '../ui/EmptyState';
import { Button, FilterChip, IconButton, SearchField, SegmentedControl } from '../ui/kit';
import { STONE_FAMILIES, stoneFamilyLabel, type StoneFamily } from '../../features/resources/stoneFamilies';

const KINDS: Array<[ResourceKind | 'all', string]> = [['all', 'Όλα'], ['stone', 'Πέτρες'], ['material', 'Υλικά'], ['component', 'STX / Εξαρτήματα']];
const PAGE_SIZE = 25;
const normalize = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase('el');

const KIND_META: Record<ResourceKind, { label: string; icon: LucideIcon }> = {
  stone: { label: 'Πέτρες', icon: Gem },
  material: { label: 'Υλικά', icon: Layers },
  component: { label: 'STX / Εξαρτήματα', icon: Puzzle },
};

/** "120 τεμ. · 3,5 m" for rows that mix units. */
function unitTotals(rows: readonly ResourceQuantityRow[]): string {
  const units = new Map<string, number>();
  rows.forEach((row) => units.set(row.unit, (units.get(row.unit) || 0) + row.quantity));
  return [...units].map(([unit, quantity]) => `${formatNumber(quantity)} ${unit}`).join(' · ');
}

function ResourceRow({ row, booked, share }: { row: ResourceQuantityRow; booked: boolean; share: number }) {
  const [open, setOpen] = useState(false);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const Icon = KIND_META[row.kind].icon;
  const family = STONE_FAMILIES.find((entry) => entry.id === row.stoneFamily) || (row.componentFamily ? { label: componentFamilyLabel(row.componentFamily), shortLabel: componentFamilyLabel(row.componentFamily), tone: 'bg-slate-100 text-slate-700 ring-slate-200' } : undefined);
  const sourceLabel = booked ? (row.products.length === 1 ? 'εγγραφή' : 'εγγραφές') : (row.products.length === 1 ? 'κωδικός' : 'κωδικοί');
  return (
    <div className={`border-b border-slate-100 last:border-0 ${open ? 'bg-slate-50' : ''}`}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="group flex w-full items-center gap-3 px-5 py-2.5 text-left transition-colors hover:bg-slate-50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-laurel-500"
      >
        <Icon size={16} className="shrink-0 text-slate-500" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="wrap-break-word text-sm font-medium text-slate-900">{row.name}</span>
            {family && <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-medium ring-1 ring-inset ${family.tone}`}>{family.shortLabel}</span>}
          </span>
          {row.description && <span className="mt-0.5 block wrap-break-word text-xs text-slate-500">{row.description}</span>}
        </span>
        <span className="hidden h-1 w-32 shrink-0 overflow-hidden rounded-full bg-slate-100 md:block" aria-hidden="true">
          <span className="block h-full rounded-full bg-slate-500" style={{ width: `${Math.max(3, share * 100)}%` }} />
        </span>
        <span className="hidden w-24 shrink-0 text-right text-xs tabular-nums text-slate-500 sm:block">{formatNumber(row.products.length)} {sourceLabel}</span>
        <span className="w-24 shrink-0 text-right text-sm font-semibold tabular-nums text-slate-900">
          {formatNumber(row.quantity)} <span className="text-xs font-normal text-slate-500">{row.unit}</span>
        </span>
        <ChevronDown size={16} className={`shrink-0 text-slate-400 transition-transform group-hover:text-slate-700 ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && <ResourceSources row={row} booked={booked} limit={limit} onMore={() => setLimit((value) => value + PAGE_SIZE)} />}
    </div>
  );
}

// Sources mount only on opening a row, keeping large catalogues inexpensive.
function ResourceSources({ row, booked, limit, onMore }: { row: ResourceQuantityRow; booked: boolean; limit: number; onMore: () => void }) {
  const max = Math.max(...row.products.map((source) => source.quantity), 0) || 1;
  return (
    <div className="pb-3 pl-12 pr-12">
      <div className="border-l-2 border-slate-200 pl-4">
        <p className="pb-1 text-xs text-slate-500">{booked ? 'Από εγγραφές εξόδων' : 'Από κωδικούς'}</p>
        <div className="divide-y divide-slate-200/70">
          {row.products.slice(0, limit).map((source, index) => (
            <div key={JSON.stringify([source.sku, source.variantSuffix, index])} className="flex items-center gap-3 py-2 text-xs">
              <span className="min-w-0 flex-1 wrap-break-word">
                {booked ? <span className="font-medium text-slate-800">{source.sku}</span> : (
                  <>
                    <SkuColorizedText sku={source.sku} suffix={source.variantSuffix} />
                    <span className="block text-xs text-slate-500">{formatNumber(source.pieces)} τεμ. προϊόντος</span>
                  </>
                )}
              </span>
              <span className="hidden h-1 w-20 overflow-hidden rounded-full bg-slate-200/70 sm:block" aria-hidden="true">
                <span className="block h-full rounded-full bg-slate-400" style={{ width: `${Math.max(4, (source.quantity / max) * 100)}%` }} />
              </span>
              <span className="w-24 shrink-0 text-right font-semibold tabular-nums text-slate-900">{formatNumber(source.quantity)} <span className="font-normal text-slate-500">{row.unit}</span></span>
            </div>
          ))}
        </div>
        {row.products.length > limit && (
          <Button variant="quiet" size="sm" onClick={onMore} className="-ml-2.5 mt-1">Περισσότερα ({formatNumber(row.products.length - limit)})</Button>
        )}
      </div>
    </div>
  );
}

export function ResourceQuantitiesPrint({ report, title = 'Πέτρες, υλικά & STX · Αποσταλμένα' }: { report?: ResourceQuantities; title?: string }) {
  if (!report) return null;
  return <section className="mb-5 rounded-xl border border-slate-200 p-3 text-[10px]">
    <h3 className="mb-2 font-black text-slate-800">{title}</h3>
    <p className="mb-2 text-slate-500">Ποσότητες από τις τρέχουσες συνταγές. Τα εξαρτήματα εμφανίζονται χωριστά από τα υλικά τους.</p>
    <table><thead><tr><th className="text-left">Είδος / περιγραφή</th><th className="text-left">Κατηγορία</th><th className="text-right">Ποσότητα</th></tr></thead><tbody>
      {report.rows.map((row) => <tr key={row.key} className="break-inside-avoid border-t border-slate-100"><td>{row.name}{row.description ? ` · ${row.description}` : ''}</td><td>{stoneFamilyLabel(row.stoneFamily) || componentFamilyLabel(row.componentFamily) || KINDS.find(([kind]) => kind === row.kind)?.[1]}</td><td className="text-right font-bold tabular-nums">{formatNumber(row.quantity)} {row.unit}</td></tr>)}
    </tbody></table>
    {report.rows.length === 0 && <p>Δεν βρέθηκαν καταγεγραμμένα υλικά.</p>}
    {report.warnings.length > 0 && <p className="mt-2 text-amber-800">Ελλιπή στοιχεία: {report.warnings.join(' · ')}</p>}
  </section>;
}

export default memo(function ResourceQuantitiesPanel({ realized, backlog, periodLabel, note, basis = 'recipe' }: { realized: ResourceQuantities; backlog?: ResourceQuantities; periodLabel: string; note?: string; basis?: 'recipe' | 'booked' }) {
  const booked = basis === 'booked';
  const [scope, setScope] = useState<'realized' | 'backlog'>('realized');
  const [kind, setKind] = useState<ResourceKind | 'all'>('all');
  const [stoneFamily, setStoneFamily] = useState<StoneFamily | 'all'>('all');
  const [componentFamily, setComponentFamily] = useState('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const report = scope === 'backlog' && backlog ? backlog : realized;

  const filtered = useMemo(() => {
    const term = normalize(search.trim());
    return report.rows.filter((row) => (kind === 'all' || row.kind === kind) && (stoneFamily === 'all' || row.stoneFamily === stoneFamily) && (componentFamily === 'all' || row.componentFamily === componentFamily) && (!term || normalize(`${row.id} ${row.name} ${row.description} ${stoneFamilyLabel(row.stoneFamily)} ${componentFamilyLabel(row.componentFamily)}`).includes(term) || row.products.some((product) => normalize(`${product.sku}${product.variantSuffix}`).includes(term))));
  }, [report, kind, stoneFamily, componentFamily, search]);

  const kindSummaries = useMemo(() => (Object.keys(KIND_META) as ResourceKind[]).map((key) => {
    const rows = report.rows.filter((row) => row.kind === key);
    const headline = key === 'stone' ? `${formatNumber(report.stonePieces)} τεμ.`
      : key === 'component' ? `${formatNumber(report.componentPieces)} τεμ.`
      : unitTotals(rows) || '0';
    return { key, rows: rows.length, headline, detail: key === 'stone' ? unitTotals(rows.filter((row) => row.unit !== 'τεμ.')) : '' };
  }), [report]);

  const stoneGroups = useMemo(() => STONE_FAMILIES.map((family) => {
    const rows = report.rows.filter((row) => row.stoneFamily === family.id);
    return { ...family, count: rows.length, quantityLabel: unitTotals(rows) };
  }).filter((family) => family.count > 0), [report]);

  // Bar lengths compare like with like: the largest row of the same unit in the current list.
  const maxByUnit = useMemo(() => {
    const map = new Map<string, number>();
    filtered.forEach((row) => map.set(row.unit, Math.max(map.get(row.unit) || 0, row.quantity)));
    return map;
  }, [filtered]);

  const maxPage = Math.max(0, Math.ceil(filtered.length / PAGE_SIZE) - 1);
  const currentPage = Math.min(page, maxPage);
  const resetPage = () => setPage(0);
  const chooseKind = (value: ResourceKind | 'all') => { setKind((current) => (current === value ? 'all' : value)); setStoneFamily('all'); setComponentFamily('all'); resetPage(); };
  const chooseFamily = (value: StoneFamily | 'all') => { setStoneFamily(value); setComponentFamily('all'); if (value !== 'all') setKind('stone'); resetPage(); };
  const filtersActive = componentFamily !== 'all' || kind !== 'all' || stoneFamily !== 'all' || search.trim() !== '';
  const clearFilters = () => { setKind('all'); setStoneFamily('all'); setComponentFamily('all'); setSearch(''); resetPage(); };

  const exportCsv = () => {
    const cells = (values: (string | number)[]) => values.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(';');
    const scopeLabel = booked ? 'Καταγεγραμμένες αγορές' : scope === 'realized' ? 'Αποσταλμένα' : 'Εκκρεμή (όλα)';
    const basisLabel = booked ? 'Γραμμές εξόδων' : 'Τρέχουσες συνταγές';
    const csv = [
      cells(['Περίοδος', 'Εύρος', 'Είδος', 'Περιγραφή', 'Κατηγορία', 'Ομάδα πέτρας', 'Ομάδα STX', 'Ποσότητα', 'Μονάδα', 'Βάση υπολογισμού']),
      ...filtered.map((row) => cells([periodLabel, scopeLabel, row.name, row.description, KINDS.find(([key]) => key === row.kind)![1], stoneFamilyLabel(row.stoneFamily), componentFamilyLabel(row.componentFamily), formatNumber(row.quantity), row.unit, basisLabel])),
      ...report.warnings.map((warning) => cells([periodLabel, scopeLabel, 'ΕΛΕΓΧΟΣ', warning, '', '', '', '', '', basisLabel])),
    ].join('\r\n');
    const url = URL.createObjectURL(new Blob(['﻿', csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = `posotites-${booked ? 'agores' : scope}.csv`; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const subtitle = booked
    ? periodLabel
    : scope === 'realized' ? `Αποσταλμένα · ${periodLabel}` : 'Υπόλοιπο προς αποστολή · όλες οι ανοιχτές παραγγελίες';
  const howItWorks = booked
    ? 'Από τις καταγεγραμμένες γραμμές εξόδων. Χωρίς αναμενόμενα έξοδα, αμοιβές εργασίας ή ανάλυση συνταγών. Οι μονάδες λαμβάνονται από τη γραμμή ή, αν λείπουν, από το τρέχον μητρώο.'
    : 'Υπολογισμός από τις τρέχουσες συνταγές, μαζί με τα υλικά μέσα στα STX. Τα εξαρτήματα και τα υλικά τους εμφανίζονται χωριστά και δεν αθροίζονται μεταξύ τους. Δεν αποτελεί μέτρηση πραγματικής κατανάλωσης εργαστηρίου.';

  return (
    <section className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white" aria-label="Ποσότητες πετρών, υλικών και STX">
      <div className="flex flex-wrap items-center gap-3 px-5 py-4">
        <div className="min-w-0 flex-1 basis-64">
          <h3 className="text-base font-semibold text-slate-900">{booked ? 'Αγορές · Πέτρες, υλικά & STX' : 'Πέτρες, υλικά & STX'}</h3>
          <p className="mt-0.5 text-sm text-slate-500">
            {subtitle}{!booked && <> · <span className="tabular-nums">{formatNumber(report.pieces)} τεμ. προϊόντων</span></>}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {backlog && (
            <SegmentedControl
              label="Εύρος"
              size="sm"
              value={scope}
              onChange={(value) => { setScope(value); resetPage(); }}
              options={[{ value: 'realized', label: 'Αποσταλμένα' }, { value: 'backlog', label: 'Εκκρεμή' }]}
            />
          )}
          <IconButton icon={Download} label="Εξαγωγή ποσοτήτων σε CSV" bordered onClick={exportCsv} />
        </div>
      </div>

      {/* Kind summaries double as the kind filter */}
      <div className="grid gap-px border-y border-slate-200 bg-slate-200 sm:grid-cols-3" role="group" aria-label="Κατηγορία υλικών">
        {kindSummaries.map(({ key, rows, headline, detail }) => {
          const active = kind === key;
          return (
            <button
              type="button"
              key={key}
              aria-pressed={active}
              disabled={rows === 0}
              onClick={() => chooseKind(key)}
              className={`relative min-w-0 px-5 py-3 text-left transition-colors disabled:cursor-default ${active ? 'bg-laurel-50' : 'bg-white enabled:hover:bg-slate-50'}`}
            >
              {active ? <span className="absolute inset-x-0 bottom-0 h-0.5 bg-laurel-500" aria-hidden="true" /> : null}
              <span className="block text-xs font-medium text-slate-500">{KIND_META[key].label}</span>
              <span className={`mt-0.5 block truncate text-lg font-semibold tabular-nums ${rows === 0 ? 'text-slate-400' : 'text-slate-900'}`}>{headline}</span>
              <span className="block truncate text-xs text-slate-500">
                {formatNumber(rows)} {rows === 1 ? 'είδος' : 'είδη'}{detail ? ` · ${detail}` : ''}
              </span>
            </button>
          );
        })}
      </div>

      <div className="space-y-3 px-5 py-4">
        <div className="flex flex-wrap items-end gap-2">
          <SearchField
            value={search}
            onChange={(value) => { setSearch(value); resetPage(); }}
            label="Αναζήτηση υλικού ή SKU"
            placeholder="Υλικό, πέτρα ή SKU…"
            className="min-w-48 flex-1"
          />
          {report.rows.some(row => row.kind === 'component') && (kind === 'all' || kind === 'component') && <div className="min-w-56"><ComponentFamilyFilter value={componentFamily} onChange={value => { setComponentFamily(value); if (value !== 'all') setKind('component'); setStoneFamily('all'); resetPage(); }} /></div>}
          {filtersActive && <Button variant="quiet" icon={X} onClick={clearFilters}>Καθαρισμός</Button>}
        </div>

        {stoneGroups.length > 0 && kind !== 'material' && kind !== 'component' && (
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Ποσότητες ανά ομάδα πέτρας">
            {stoneGroups.map((family) => {
              const active = stoneFamily === family.id;
              return (
                <FilterChip key={family.id} active={active} onClick={() => chooseFamily(active ? 'all' : family.id)}>
                  {family.shortLabel}
                  <span className={`font-medium tabular-nums ${active ? 'text-laurel-700' : 'text-slate-500'}`}>{family.quantityLabel}</span>
                </FilterChip>
              );
            })}
          </div>
        )}

        {/* Method note and data warnings, out of the way until needed */}
        <details className="group text-xs text-slate-600">
          <summary className="flex w-fit cursor-pointer list-none items-center gap-1 font-medium text-slate-600 hover:text-slate-900">
            Πώς υπολογίζεται
            <ChevronDown size={14} className="transition-transform group-open:rotate-180" aria-hidden="true" />
          </summary>
          <p className="mt-1.5 max-w-3xl leading-relaxed">{howItWorks}{note ? ` ${note}` : ''}</p>
        </details>
        {report.warnings.length > 0 && (
          <details className="group rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
            <summary className="flex cursor-pointer list-none items-center gap-2 font-medium">
              <AlertTriangle size={16} className="shrink-0 text-amber-700" aria-hidden="true" />
              {booked ? 'Έλεγχος μονάδων / αντιστοίχισης' : 'Ελλιπή στοιχεία συνταγών · οι ποσότητες είναι μερικές'}
              <span className="font-semibold tabular-nums">{formatNumber(report.warnings.length)}</span>
              <ChevronDown size={16} className="ml-auto shrink-0 transition-transform group-open:rotate-180" aria-hidden="true" />
            </summary>
            <ul className="mt-2 max-h-40 space-y-1 overflow-auto pl-5 text-xs">{report.warnings.map((warning) => <li key={warning} className="list-disc">{warning}</li>)}</ul>
          </details>
        )}
      </div>

      <div className="border-t border-slate-200">
        {filtered.length > 0 && (
          <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-2 text-xs font-semibold text-slate-500">
            <span>{formatNumber(filtered.length)} {filtered.length === 1 ? 'είδος' : 'είδη'}{filtersActive ? ' · φιλτραρισμένα' : ''}</span>
            <span className="pr-7">Ποσότητα</span>
          </div>
        )}
        <div key={`${scope}:${kind}:${stoneFamily}:${componentFamily}:${search}:${currentPage}`} className="max-h-112 overflow-y-auto overscroll-contain custom-scrollbar">
          {filtered.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE).map((row) => (
            <ResourceRow key={row.key} row={row} booked={booked} share={row.quantity / (maxByUnit.get(row.unit) || 1)} />
          ))}
          {filtered.length === 0 && (
            <EmptyState
              variant="plain"
              size="compact"
              icon={Package}
              title={filtersActive ? 'Τίποτα με αυτά τα φίλτρα' : 'Δεν βρέθηκαν καταγεγραμμένα υλικά'}
              action={filtersActive ? <Button size="sm" onClick={clearFilters}>Καθαρισμός φίλτρων</Button> : undefined}
            />
          )}
        </div>
      </div>

      {maxPage > 0 && (
        <div className="flex items-center justify-between gap-2 border-t border-slate-200 px-3 py-2 text-xs text-slate-600">
          <Button variant="quiet" size="sm" icon={ChevronLeft} disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Προηγούμενα</Button>
          <span className="tabular-nums">{formatNumber(currentPage + 1)} / {formatNumber(maxPage + 1)}</span>
          <Button variant="quiet" size="sm" disabled={currentPage === maxPage} onClick={() => setPage(currentPage + 1)}>Επόμενα <ChevronRight size={14} aria-hidden="true" /></Button>
        </div>
      )}
    </section>
  );
});
