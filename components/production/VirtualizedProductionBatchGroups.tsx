import { formatNumber } from '../../utils/numberFormat';
import React, { memo, useMemo } from 'react';
import { Check, Minus } from 'lucide-react';
import { Gender, ProductionBatch } from '../../types';
import {
    sortProductionDisplayLevel1Keys,
    type ProductionDisplayGroupMode,
    type ProductionDisplaySortOrder,
} from '../../features/production/workflowSelectors';

type DisplayBatch = ProductionBatch & { customer_name?: string };

type GenderConfig = Record<string, { label: string; style: string }>;

type VirtualRow =
    | {
          type: 'level';
          key: string;
          level1Key: string;
          count: number;
          batchIds: string[];
      }
    | {
          type: 'collection';
          key: string;
          level1Key: string;
          collectionName: string;
      }
    | {
          type: 'batch';
          key: string;
          batch: DisplayBatch;
      };

type Props = {
    groupedData: Record<string, Record<string, DisplayBatch[]>>;
    groupMode: ProductionDisplayGroupMode;
    sortOrder: ProductionDisplaySortOrder;
    genderConfig: GenderConfig;
    multiSelectIds: Set<string>;
    className?: string;
    onToggleGroupSelect: (batchIds: string[], selectAll: boolean) => void;
    renderBatch: (batch: DisplayBatch) => React.ReactNode;
    emptyState?: React.ReactNode;
    mobileTopIndicator?: React.ReactNode;
};

const SORTED_GENDERS = [Gender.Women, Gender.Men, Gender.Unisex, 'Unknown'];
type VirtualRowsLayoutKeyRow = Pick<VirtualRow, 'key' | 'type'>;

export function getProductionVirtualBatchRowClassName(): string {
    return 'pl-1 pr-1 py-1.5 overflow-visible';
}

export function getProductionGroupedRowsClassName(): string {
    return 'flex flex-col pb-2';
}

function hashVirtualRowsLayoutSignature(value: string): string {
    let hash = 5381;
    for (let index = 0; index < value.length; index += 1) {
        hash = ((hash << 5) + hash) ^ value.charCodeAt(index);
    }
    return (hash >>> 0).toString(36);
}

export function getProductionVirtualRowsLayoutKey(
    groupMode: ProductionDisplayGroupMode,
    sortOrder: ProductionDisplaySortOrder,
    rows: readonly VirtualRowsLayoutKeyRow[],
): string {
    const rowSignature = rows.map((row) => `${row.type}:${row.key}`).join('|');
    return `layout:${hashVirtualRowsLayoutSignature(`${groupMode}|${sortOrder}|${rowSignature}`)}`;
}

export function getProductionVirtualDomRowKey(rowsLayoutKey: string, virtualRowKey: React.Key): string {
    return `${rowsLayoutKey}:${String(virtualRowKey)}`;
}

function flattenGroupedRows(
    groupedData: Record<string, Record<string, DisplayBatch[]>>,
    groupMode: ProductionDisplayGroupMode,
    sortOrder: ProductionDisplaySortOrder,
): VirtualRow[] {
    const level1Keys =
        groupMode === 'customer'
            ? sortProductionDisplayLevel1Keys(Object.keys(groupedData), groupedData as any, groupMode, sortOrder)
            : SORTED_GENDERS;

    const rows: VirtualRow[] = [];
    level1Keys.forEach((level1Key) => {
        const l1Batches = groupedData[level1Key];
        if (!l1Batches || Object.keys(l1Batches).length === 0) return;

        const collectionKeys = Object.keys(l1Batches);
        const allBatches = collectionKeys.flatMap((collectionKey) => l1Batches[collectionKey]);
        const batchIds = allBatches.map((batch) => batch.id);
        rows.push({
            type: 'level',
            key: `level:${level1Key}`,
            level1Key,
            count: allBatches.length,
            batchIds,
        });

        collectionKeys.forEach((collectionName) => {
            rows.push({
                type: 'collection',
                key: `collection:${level1Key}:${collectionName}`,
                level1Key,
                collectionName,
            });

            const batches = l1Batches[collectionName];
            batches.forEach((batch) => {
                rows.push({ type: 'batch', key: `batch:${batch.id}`, batch });
            });
        });
    });
    return rows;
}

function VirtualizedProductionBatchGroups({
    groupedData,
    groupMode,
    sortOrder,
    genderConfig,
    multiSelectIds,
    className = '',
    onToggleGroupSelect,
    renderBatch,
    emptyState,
    mobileTopIndicator,
}: Props) {
    const rows = useMemo(
        () => flattenGroupedRows(groupedData, groupMode, sortOrder),
        [groupedData, groupMode, sortOrder],
    );

    const rowsLayoutKey = useMemo(
        () => getProductionVirtualRowsLayoutKey(groupMode, sortOrder, rows),
        [groupMode, sortOrder, rows],
    );

    const sections = useMemo(() => {
        const result: Array<{ level: Extract<VirtualRow, { type: 'level' }>; rows: Array<Exclude<VirtualRow, { type: 'level' }>> }> = [];
        for (const row of rows) {
            if (row.type === 'level') result.push({ level: row, rows: [] });
            else result[result.length - 1].rows.push(row);
        }
        return result;
    }, [rows]);

    return (
        <div
            className={`${className} overflow-y-auto custom-scrollbar`}
            style={{ overflowAnchor: 'none' }}
        >
            {mobileTopIndicator}
            {rows.length === 0 ? (
                emptyState || null
            ) : (
                <div className={getProductionGroupedRowsClassName()}>
                    {sections.map(({ level, rows: sectionRows }) => (
                        // Κάθε ομάδα έχει δικό της πλαίσιο, ώστε ο τίτλος της να μένει κολλημένος όσο κυλούν οι κάρτες της.
                        <section key={getProductionVirtualDomRowKey(rowsLayoutKey, level.key)}>
                            {/* z-30: above the "moving" overlay (z-20) of the cards that scroll under the sticky group title. */}
                            <div className="sticky top-0 z-30">
                                <LevelHeader
                                    row={level}
                                    groupMode={groupMode}
                                    genderConfig={genderConfig}
                                    multiSelectIds={multiSelectIds}
                                    onToggleGroupSelect={onToggleGroupSelect}
                                />
                            </div>
                            <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,17.5rem),1fr))] gap-x-1">
                                {sectionRows.map((row) => row.type === 'collection' ? (
                                    <p key={getProductionVirtualDomRowKey(rowsLayoutKey, row.key)} className="col-span-full truncate px-1 pb-0.5 pt-2 text-xs font-medium text-slate-500" title={row.collectionName}>
                                        {row.collectionName}
                                    </p>
                                ) : (
                                    <div key={getProductionVirtualDomRowKey(rowsLayoutKey, row.key)} className={`${getProductionVirtualBatchRowClassName()} [&>*]:h-full`}>
                                        {renderBatch(row.batch)}
                                    </div>
                                ))}
                            </div>
                        </section>
                    ))}
                </div>
            )}
        </div>
    );
}

function LevelHeader({
    row,
    groupMode,
    genderConfig,
    multiSelectIds,
    onToggleGroupSelect,
}: {
    row: Extract<VirtualRow, { type: 'level' }>;
    groupMode: ProductionDisplayGroupMode;
    genderConfig: GenderConfig;
    multiSelectIds: Set<string>;
    onToggleGroupSelect: (batchIds: string[], selectAll: boolean) => void;
}) {
    const allSelected = row.batchIds.length > 0 && row.batchIds.every((id) => multiSelectIds.has(id));
    const someSelected = row.batchIds.some((id) => multiSelectIds.has(id)) && !allSelected;
    const label = groupMode === 'customer' ? row.level1Key : (genderConfig[row.level1Key] || genderConfig.Unknown)?.label;

    return (
        <div className="flex items-center gap-2 border-b border-slate-200 bg-slate-100 px-1 py-2">
            {groupMode === 'customer' && (
                <button
                    type="button"
                    onClick={(event) => {
                        event.stopPropagation();
                        onToggleGroupSelect(row.batchIds, !allSelected);
                    }}
                    aria-pressed={allSelected}
                    aria-label={`${allSelected ? 'Αποεπιλογή' : 'Επιλογή'} όλων: ${row.level1Key}`}
                    title={allSelected ? 'Αποεπιλογή όλων' : 'Επιλογή όλων'}
                    className={`grid h-5 w-5 shrink-0 place-items-center rounded-md border transition-colors ${
                        allSelected || someSelected
                            ? 'border-laurel-600 bg-laurel-600 text-white'
                            : 'border-slate-300 bg-white hover:border-laurel-500'
                    }`}
                >
                    {allSelected ? <Check size={13} strokeWidth={3} /> : someSelected ? <Minus size={13} strokeWidth={3} /> : null}
                </button>
            )}
            <span className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-800" title={label}>{label}</span>
            <span className="shrink-0 text-xs tabular-nums text-slate-500">{formatNumber(row.count)}</span>
        </div>
    );
}

function propsAreEqual(prev: Props, next: Props): boolean {
    return (
        prev.groupedData === next.groupedData &&
        prev.groupMode === next.groupMode &&
        prev.sortOrder === next.sortOrder &&
        prev.genderConfig === next.genderConfig &&
        prev.multiSelectIds === next.multiSelectIds &&
        prev.className === next.className &&
        prev.emptyState === next.emptyState &&
        prev.mobileTopIndicator === next.mobileTopIndicator &&
        prev.renderBatch === next.renderBatch &&
        prev.onToggleGroupSelect === next.onToggleGroupSelect
    );
}

export default memo(VirtualizedProductionBatchGroups, propsAreEqual);
