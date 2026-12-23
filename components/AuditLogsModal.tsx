import { useEscapeToClose } from '../hooks/useEscapeToClose';
import React, { useState, useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useVirtualizer } from '@tanstack/react-virtual';
import { api } from '../lib/supabase';
import { Clock, RefreshCw } from 'lucide-react';
import EmptyState from './ui/EmptyState';
import IliosLoader from './ui/IliosLoader';
import PageErrorState from './ui/PageErrorState';
import { DIALOG, DialogHeader, IconButton, OVERLAY, SearchField } from './ui/kit';

interface Props {
    onClose: () => void;
}

export default function AuditLogsModal({ onClose }: Props) {
    useEscapeToClose(onClose);
    const { data: logs, isLoading, isError, error, refetch, isRefetching } = useQuery({
        queryKey: ['auditLogs'],
        queryFn: api.getAuditLogs
    });

    const [searchTerm, setSearchTerm] = useState('');
    const listParentRef = useRef<HTMLDivElement>(null);

    const filteredLogs = React.useMemo(() => {
        if (!logs) return [];
        if (!searchTerm) return logs;

        const lowerSearch = searchTerm.toLowerCase();
        return logs.filter(log =>
            log.action.toLowerCase().includes(lowerSearch) ||
            log.user_name.toLowerCase().includes(lowerSearch) ||
            (log.details && JSON.stringify(log.details).toLowerCase().includes(lowerSearch))
        );
    }, [logs, searchTerm]);

    const rowVirtualizer = useVirtualizer({
        count: filteredLogs.length,
        getScrollElement: () => listParentRef.current,
        estimateSize: () => 88,
        overscan: 5
    });

    return (
        <div className={`fixed inset-0 z-200 flex items-center justify-center p-4 ${OVERLAY}`}>
            <div role="dialog" aria-modal="true" aria-labelledby="audit-logs-title" className={`${DIALOG} h-[85dvh] w-full max-w-4xl`}>
                <DialogHeader
                    icon={Clock}
                    titleId="audit-logs-title"
                    title="Ιστορικό Ενεργειών"
                    description="Οι πιο πρόσφατες ενέργειες (έως 200)"
                    onClose={onClose}
                    actions={(
                        <IconButton
                            icon={RefreshCw}
                            label="Ανανέωση"
                            onClick={() => refetch()}
                            disabled={isRefetching}
                            className={isRefetching ? 'animate-spin' : ''}
                        />
                    )}
                />

                <div className="shrink-0 border-b border-slate-200 px-5 py-3">
                    <SearchField value={searchTerm} onChange={setSearchTerm} label="Αναζήτηση στο ιστορικό" placeholder="Αναζήτηση ανά χρήστη, ενέργεια ή λεπτομέρειες…" />
                </div>

                {isLoading ? (
                    <IliosLoader shape="list" variant="section" label="Φόρτωση ιστορικού…" className="flex-1" />
                ) : isError ? (
                    <PageErrorState message="Το ιστορικό δεν φορτώθηκε." detail={(error as Error)?.message} onRetry={() => { void refetch(); }} className="m-5" />
                ) : filteredLogs.length === 0 ? (
                    <EmptyState icon={Clock} title="Δεν βρέθηκαν εγγραφές" hint={searchTerm ? 'Δοκιμάστε άλλον όρο αναζήτησης' : undefined} variant="plain" className="flex-1" />
                ) : (
                    <div ref={listParentRef} className="custom-scrollbar min-h-0 flex-1 overflow-y-auto">
                        <div style={{ height: `${rowVirtualizer.getTotalSize()}px`, position: 'relative', width: '100%' }}>
                            {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                                const log = filteredLogs[virtualRow.index];
                                return (
                                    <div
                                        key={log.id}
                                        className="absolute left-0 top-0 grid w-full grid-cols-1 content-center gap-x-6 gap-y-1 border-b border-slate-100 px-5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:items-center"
                                        style={{ height: `${virtualRow.size}px`, transform: `translateY(${virtualRow.start}px)` }}
                                    >
                                        <div className="min-w-0">
                                            <p className="truncate text-sm font-semibold text-slate-900" title={log.action}>{log.action}</p>
                                            <p className="truncate text-xs tabular-nums text-slate-500">
                                                <span className="font-medium text-slate-700">{log.user_name}</span> · {new Date(log.created_at).toLocaleString('el-GR')}
                                            </p>
                                        </div>
                                        {log.details && Object.keys(log.details).length > 0 && (
                                            <dl className="custom-scrollbar max-h-9 min-w-0 overflow-y-auto text-xs sm:max-h-16">
                                                {Object.entries(log.details).map(([key, value]) => (
                                                    <div key={key} className="flex gap-1.5">
                                                        <dt className="shrink-0 text-slate-500">{key}:</dt>
                                                        <dd className="break-all text-slate-700">{typeof value === 'object' ? JSON.stringify(value) : String(value)}</dd>
                                                    </div>
                                                ))}
                                            </dl>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
