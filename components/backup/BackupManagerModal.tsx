import Spinner from '../ui/Spinner';
import { formatNumber } from '../../utils/numberFormat';

import React, { useEffect, useMemo, useState } from 'react';
import {
    FileJson, FileText, Upload, ChevronDown, ChevronRight,
    Database, AlertTriangle, Info, ShieldCheck,
} from 'lucide-react';
import {
    BACKUP_CATEGORIES,
    BACKUP_PRESETS,
    BACKUP_TABLE_REGISTRY,
    BackupExportOptions,
    BackupRestoreOptions,
    ValidationResult,
    AutomaticBackupRecord,
    getDefaultExportOptions,
    getDefaultRestoreOptions,
    resolveExportTables,
    resolveTableDependencies,
    validateBackup,
} from '../../lib/backupConfig';
import { api } from '../../lib/supabase';
import { buildRestoreImpact } from '../../lib/backupEngine';
import { createRecoveryBundle } from '../../lib/backupPackage';
import { downloadBlob } from '../../utils/exportUtils';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import { Button, DIALOG, DialogFooter, DialogHeader, Field, INPUT, OVERLAY } from '../ui/kit';

export type BackupManagerMode = 'export' | 'restore';
export type BackupExportKind = 'recovery' | 'migration' | 'prisma';

interface BackupManagerModalProps {
    isOpen: boolean;
    mode: BackupManagerMode;
    onClose: () => void;
    restoreData?: unknown;
    onRunExport: (options: BackupExportOptions, format: BackupExportKind, password?: string) => void;
    onRunRestore: (data: unknown, options: BackupRestoreOptions) => void;
    onPickRestoreFile?: () => void;
    onLoadAutomaticBackup?: (backup: unknown) => void;
    encryptedRestorePending?: boolean;
    onUnlockRestore?: (password: string) => Promise<void>;
}

const GROUP_TITLE = 'mb-1.5 text-sm font-semibold text-slate-900';

function ToggleRow({
    label,
    description,
    checked,
    onChange,
    disabled,
    warning,
}: {
    label: string;
    description?: string;
    checked: boolean;
    onChange: (v: boolean) => void;
    disabled?: boolean;
    warning?: string;
}) {
    return (
        <label className={`flex items-start gap-3 py-2.5 ${disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}>
            <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 shrink-0 accent-ink"
                checked={checked}
                disabled={disabled}
                onChange={(e) => onChange(e.target.checked)}
            />
            <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-slate-900">{label}</span>
                {description && <span className="mt-0.5 block text-xs text-slate-500">{description}</span>}
                {warning && checked && <span className="mt-1 flex items-start gap-1.5 text-xs font-semibold text-amber-800"><AlertTriangle size={14} className="shrink-0" aria-hidden /> {warning}</span>}
            </span>
        </label>
    );
}

function TableCheck({ label, count, checked, onChange }: { label: string; count: string; checked: boolean; onChange: (checked: boolean) => void }) {
    return (
        <label className="flex min-h-8 cursor-pointer items-center gap-2.5 rounded-lg px-2 transition-colors hover:bg-slate-50">
            <input type="checkbox" className="h-4 w-4 shrink-0 accent-ink" checked={checked} onChange={(e) => onChange(e.target.checked)} />
            <span className="min-w-0 flex-1 text-sm text-slate-700">{label}</span>
            <span className="text-xs tabular-nums text-slate-500">{count}</span>
        </label>
    );
}

export default function BackupManagerModal({
    isOpen,
    mode,
    onClose,
    restoreData,
    onRunExport,
    onRunRestore,
    onPickRestoreFile,
    onLoadAutomaticBackup,
    encryptedRestorePending,
    onUnlockRestore,
}: BackupManagerModalProps) {
    const [exportOptions, setExportOptions] = useState<BackupExportOptions>(getDefaultExportOptions());
    const [restoreOptions, setRestoreOptions] = useState<BackupRestoreOptions>(getDefaultRestoreOptions());
    const [selectedPresetId, setSelectedPresetId] = useState('full');
    const [tableStats, setTableStats] = useState<Record<string, number>>({});
    const [loadingStats, setLoadingStats] = useState(false);
    const [expandedCategories, setExpandedCategories] = useState<Set<string>>(new Set(BACKUP_CATEGORIES.map((c) => c.id)));
    const [validation, setValidation] = useState<ValidationResult | null>(null);
    const [encryptRecovery, setEncryptRecovery] = useState(false);
    const [recoveryPassword, setRecoveryPassword] = useState('');
    const [automaticBackups, setAutomaticBackups] = useState<AutomaticBackupRecord[]>([]);
    const [automaticBackupError, setAutomaticBackupError] = useState('');
    const [creatingAutomaticBackup, setCreatingAutomaticBackup] = useState(false);
    const [automaticActionKey, setAutomaticActionKey] = useState('');
    const [unlockPassword, setUnlockPassword] = useState('');
    const [unlockError, setUnlockError] = useState('');
    const [unlocking, setUnlocking] = useState(false);
    useEscapeToClose(onClose, !isOpen || unlocking || creatingAutomaticBackup || !!automaticActionKey);

    useEffect(() => {
        if (!isOpen) return;
        if (mode === 'export') {
            setExportOptions(getDefaultExportOptions());
            setSelectedPresetId('full');
            setEncryptRecovery(false);
            setRecoveryPassword('');
        }
    }, [isOpen, mode]);

    useEffect(() => {
        if (!isOpen || mode !== 'export') return;
        setLoadingStats(true);
        api.getBackupTableStats()
            .then(setTableStats)
            .catch(() => setTableStats({}))
            .finally(() => setLoadingStats(false));
    }, [isOpen, mode]);

    useEffect(() => {
        if (!isOpen || mode !== 'export') return;
        api.listAutomaticBackups()
            .then((result) => {
                setAutomaticBackups(result.backups);
                setAutomaticBackupError('');
            })
            .catch((error) => setAutomaticBackupError(error?.message || 'Τα αυτόματα backup δεν έχουν ρυθμιστεί.'));
    }, [isOpen, mode]);

    const createAutomaticBackup = async () => {
        setCreatingAutomaticBackup(true);
        setAutomaticBackupError('');
        try {
            await api.createAutomaticBackup();
            const result = await api.listAutomaticBackups();
            setAutomaticBackups(result.backups);
            if (result.backups[0]) {
                const verification = await api.verifyAutomaticBackup(result.backups[0].key);
                if (!verification.valid) throw new Error('Το νέο αυτόματο backup απέτυχε στην επαλήθευση.');
            }
        } catch (error: any) {
            setAutomaticBackupError(error?.message || 'Αποτυχία αυτόματου backup.');
        } finally {
            setCreatingAutomaticBackup(false);
        }
    };

    const downloadAutomaticBackup = async (backup: AutomaticBackupRecord) => {
        setAutomaticActionKey(backup.key);
        setAutomaticBackupError('');
        try {
            const data = await api.downloadAutomaticBackup(backup.key);
            const bytes = await createRecoveryBundle(data);
            downloadBlob(
                new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], { type: 'application/octet-stream' }),
                `ilios_automatic_${backup.uploaded.replace(/[:.]/g, '-')}.iliosbackup`,
            );
        } catch (error: any) {
            setAutomaticBackupError(error?.message || 'Αποτυχία λήψης backup.');
        } finally {
            setAutomaticActionKey('');
        }
    };

    const loadAutomaticBackupForRestore = async (backup: AutomaticBackupRecord) => {
        setAutomaticActionKey(backup.key);
        setAutomaticBackupError('');
        try {
            const data = await api.downloadAutomaticBackup(backup.key);
            onLoadAutomaticBackup?.(data);
        } catch (error: any) {
            setAutomaticBackupError(error?.message || 'Αποτυχία φόρτωσης backup.');
        } finally {
            setAutomaticActionKey('');
        }
    };

    useEffect(() => {
        if (!isOpen || mode !== 'restore' || !restoreData) {
            setValidation(null);
            return;
        }
        const result = validateBackup(restoreData);
        setValidation(result);
        const defaultTables = result.exportOptions?.tables?.length
            ? result.exportOptions.tables
            : result.availableTables;
        setRestoreOptions({
            ...getDefaultRestoreOptions(defaultTables),
            mode: defaultTables.length === result.availableTables.length ? 'exact' : 'merge',
            restoreConfig: result.hasConfig,
            includeSyncQueue: result.hasSyncQueue,
            includeLocalExtras: result.hasExtras || true,
            includeImages: result.imageCount > 0,
        });
    }, [isOpen, mode, restoreData]);

    const resolvedExportTables = useMemo(
        () => resolveExportTables(exportOptions),
        [exportOptions],
    );

    const exportSummary = useMemo(() => {
        const rowCount = resolvedExportTables.reduce((sum, t) => sum + (tableStats[t] ?? 0), 0);
        const parts = [
            `${formatNumber(resolvedExportTables.length)} πίνακες`,
            loadingStats ? '~… εγγραφές' : `~${formatNumber(rowCount)} εγγραφές`,
            exportOptions.includeImages ? 'εικόνες ναι' : 'εικόνες όχι',
        ];
        return parts.join(' • ');
    }, [resolvedExportTables, tableStats, loadingStats, exportOptions.includeImages]);

    const applyPreset = (presetId: string) => {
        const preset = BACKUP_PRESETS.find((p) => p.id === presetId);
        if (!preset) return;
        setSelectedPresetId(presetId);
        setExportOptions({ ...preset.options });
    };

    const toggleExportTable = (table: string, checked: boolean) => {
        setSelectedPresetId('custom');
        setExportOptions((prev) => {
            const next = checked
                ? [...prev.tables, table]
                : prev.tables.filter((t) => t !== table);
            return { ...prev, tables: [...new Set(next)] };
        });
    };

    const toggleCategoryTables = (categoryId: string, checked: boolean) => {
        setSelectedPresetId('custom');
        const categoryTables = BACKUP_TABLE_REGISTRY.filter((e) => e.category === categoryId).map((e) => e.table);
        setExportOptions((prev) => {
            let next = [...prev.tables];
            if (checked) {
                next = [...next, ...categoryTables];
            } else {
                next = next.filter((t) => !categoryTables.includes(t));
            }
            return { ...prev, tables: [...new Set(next)] };
        });
    };

    const toggleRestoreTable = (table: string, checked: boolean) => {
        setRestoreOptions((prev) => {
            const next = checked
                ? [...prev.tables, table]
                : prev.tables.filter((t) => t !== table);
            const tables = resolveTableDependencies([...new Set(next)]);
            return {
                ...prev,
                tables,
                mode: tables.length === validation?.availableTables.length ? prev.mode : (prev.mode === 'exact' ? 'merge' : prev.mode),
            };
        });
    };

    const isRestorePartial = useMemo(() => {
        if (!validation) return false;
        return restoreOptions.tables.length < validation.availableTables.length;
    }, [validation, restoreOptions.tables]);

    const restoreImpact = useMemo(() => {
        if (!validation) return null;
        return buildRestoreImpact(
            validation.availableTables,
            restoreOptions.tables,
            restoreOptions.mode ?? 'merge',
        );
    }, [validation, restoreOptions.tables, restoreOptions.mode]);

    const handleRecoveryBackup = () => {
        if (encryptRecovery && recoveryPassword.length < 8) return;
        if (exportOptions.includeConfigSecrets && !encryptRecovery) return;
        onRunExport(exportOptions, 'recovery', encryptRecovery ? recoveryPassword : undefined);
    };

    const handleMigrationExport = (format: 'migration' | 'prisma') => {
        onRunExport(exportOptions, format);
    };

    const handleRestore = () => {
        if (!restoreData || !validation?.valid) return;
        onRunRestore(restoreData, restoreOptions);
    };

    const unlockRestore = async () => {
        if (!onUnlockRestore || unlockPassword.length < 8) return;
        setUnlocking(true);
        setUnlockError('');
        try {
            await onUnlockRestore(unlockPassword);
            setUnlockPassword('');
        } catch (error: any) {
            setUnlockError(error?.message || 'Ο κωδικός δεν είναι σωστός.');
        } finally {
            setUnlocking(false);
        }
    };

    if (!isOpen) return null;

    const selectedPreset = BACKUP_PRESETS.find((p) => p.id === selectedPresetId);
    const secretsNeedEncryption = exportOptions.includeConfigSecrets && !encryptRecovery;
    const latestAutomatic = automaticBackups[0];
    const tableLabel = (table: string) => BACKUP_TABLE_REGISTRY.find((e) => e.table === table)?.label ?? table;

    return (
        <div className={`fixed inset-0 z-50 flex items-center justify-center p-4 ${OVERLAY}`}>
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="backup-manager-title"
                className={`${DIALOG} w-full max-w-2xl`}
            >
                <DialogHeader
                    icon={Database}
                    titleId="backup-manager-title"
                    title={mode === 'export' ? 'Εξαγωγή & Backup' : 'Επαναφορά Backup'}
                    description={mode === 'export'
                        ? 'Επιλέξτε τι θα συμπεριληφθεί στο αντίγραφο ασφαλείας'
                        : 'Επιλέξτε τι θα επαναφερθεί από το αρχείο'}
                    onClose={onClose}
                />

                <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto">
                    {mode === 'export' && (
                        <div className="divide-y divide-slate-200">
                            <section className="p-5">
                                <div className="flex flex-wrap items-start justify-between gap-3">
                                    <div className="flex min-w-0 flex-1 basis-64 items-start gap-3">
                                        {automaticBackupError || !latestAutomatic
                                            ? <AlertTriangle size={20} className="mt-0.5 shrink-0 text-amber-600" aria-hidden />
                                            : <ShieldCheck size={20} className="mt-0.5 shrink-0 text-emerald-700" aria-hidden />}
                                        <div className="min-w-0">
                                            <h3 className="text-sm font-semibold text-slate-900">Αυτόματη προστασία</h3>
                                            {latestAutomatic ? (
                                                <p className="mt-0.5 text-sm tabular-nums text-slate-700">
                                                    Τελευταίο: {new Date(latestAutomatic.uploaded).toLocaleString('el-GR')} · {formatNumber(Math.max(1, Math.round(latestAutomatic.size / 1024 / 1024)))} MB
                                                </p>
                                            ) : (
                                                <p className="mt-0.5 text-sm text-slate-700">Δεν υπάρχει ακόμη επαληθευμένο server backup.</p>
                                            )}
                                            <p className="mt-0.5 text-xs text-slate-500">
                                                {latestAutomatic ? 'Επόμενο καθημερινά στις 02:00 · ' : ''}Διατήρηση: 30 ημερήσια + 12 μηνιαία
                                            </p>
                                        </div>
                                    </div>
                                    <Button onClick={createAutomaticBackup} disabled={creatingAutomaticBackup}>
                                        {creatingAutomaticBackup ? <Spinner size={16} aria-hidden /> : null}
                                        {creatingAutomaticBackup ? 'Δημιουργία…' : 'Backup τώρα'}
                                    </Button>
                                </div>
                                {automaticBackupError && <p role="alert" className="mt-3 rounded-xl bg-amber-50 px-3 py-2.5 text-sm font-medium text-amber-900">{automaticBackupError}</p>}
                                {automaticBackups.length > 0 && (
                                    <ul className="mt-3 divide-y divide-slate-100 border-t border-slate-100">
                                        {automaticBackups.slice(0, 5).map((backup) => (
                                            <li key={backup.key} className="flex items-center gap-1 py-1.5 text-sm">
                                                <span className="flex-1 tabular-nums text-slate-700">{new Date(backup.uploaded).toLocaleString('el-GR')}</span>
                                                <Button size="sm" variant="quiet" disabled={automaticActionKey === backup.key} onClick={() => downloadAutomaticBackup(backup)}>Λήψη</Button>
                                                <Button size="sm" variant="danger-quiet" disabled={automaticActionKey === backup.key || !onLoadAutomaticBackup} onClick={() => loadAutomaticBackupForRestore(backup)}>Επαναφορά</Button>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </section>

                            <section className="p-5">
                                <Field label="Πρότυπο" hint={selectedPreset?.description}>
                                    <select value={selectedPresetId} onChange={(e) => applyPreset(e.target.value)} className={INPUT}>
                                        {BACKUP_PRESETS.map((p) => (
                                            <option key={p.id} value={p.id}>{p.label}</option>
                                        ))}
                                        <option value="custom">Προσαρμοσμένο</option>
                                    </select>
                                </Field>

                                <h3 className={`${GROUP_TITLE} mt-5`}>Επιλογές περιεχομένου</h3>
                                <div className="divide-y divide-slate-100">
                                    <ToggleRow
                                        label="Εικόνες προϊόντων"
                                        description="Λήψη εικόνων από cloud storage (αυξάνει το μέγεθος)"
                                        checked={exportOptions.includeImages}
                                        onChange={(v) => setExportOptions((p) => ({ ...p, includeImages: v }))}
                                    />
                                    <ToggleRow
                                        label="Ρυθμίσεις σύνδεσης"
                                        description="URL Supabase, τοπική λειτουργία κ.λπ."
                                        checked={exportOptions.includeConfig}
                                        onChange={(v) => setExportOptions((p) => ({ ...p, includeConfig: v, includeConfigSecrets: v ? p.includeConfigSecrets : false }))}
                                    />
                                    <ToggleRow
                                        label="API Keys (ευαίσθητα)"
                                        description="Supabase anon key, Worker auth, Gemini API"
                                        checked={exportOptions.includeConfigSecrets}
                                        disabled={!exportOptions.includeConfig}
                                        warning="Τα API keys είναι ευαίσθητα — μοιραστείτε το backup με προσοχή"
                                        onChange={(v) => setExportOptions((p) => ({ ...p, includeConfigSecrets: v }))}
                                    />
                                    <ToggleRow
                                        label="Ουρά offline συγχρονισμού"
                                        checked={exportOptions.includeSyncQueue}
                                        onChange={(v) => setExportOptions((p) => ({ ...p, includeSyncQueue: v }))}
                                    />
                                    <ToggleRow
                                        label="Τοπικά extras"
                                        description="Χρώματα ετικετών, ιστορικό βελτιστοποίησης εικόνων"
                                        checked={exportOptions.includeLocalExtras}
                                        onChange={(v) => setExportOptions((p) => ({ ...p, includeLocalExtras: v }))}
                                    />
                                </div>
                            </section>

                            <section className="p-5">
                                <h3 className={GROUP_TITLE}>Ασφάλεια αρχείου</h3>
                                <ToggleRow
                                    label="Κρυπτογράφηση recovery backup με κωδικό"
                                    checked={encryptRecovery}
                                    onChange={setEncryptRecovery}
                                />
                                {secretsNeedEncryption && (
                                    <p role="status" className="rounded-xl bg-amber-50 px-3 py-2.5 text-sm font-medium text-amber-900">Όταν περιλαμβάνονται API keys, το recovery backup χρειάζεται κρυπτογράφηση.</p>
                                )}
                                {encryptRecovery && (
                                    <Field
                                        label="Κωδικός backup"
                                        className="mt-1"
                                        error={recoveryPassword.length > 0 && recoveryPassword.length < 8 ? 'Ο κωδικός πρέπει να έχει τουλάχιστον 8 χαρακτήρες.' : null}
                                    >
                                        <input
                                            type="password"
                                            autoComplete="new-password"
                                            value={recoveryPassword}
                                            onChange={(event) => setRecoveryPassword(event.target.value)}
                                            placeholder="Τουλάχιστον 8 χαρακτήρες"
                                            className={INPUT}
                                        />
                                    </Field>
                                )}
                                <p className="mt-3 flex gap-2 text-xs leading-relaxed text-slate-500">
                                    <Info size={14} className="mt-0.5 shrink-0" aria-hidden />
                                    Οι λογαριασμοί Supabase Auth δεν μπορούν να εξαχθούν από τον browser. Τα προφίλ (profiles) μπορούν να συμπεριληφθούν, αλλά οι κωδικοί πρέπει να δημιουργηθούν ξανά.
                                </p>
                            </section>

                            <section className="p-5">
                                <h3 className={GROUP_TITLE}>Πίνακες δεδομένων</h3>
                                <div className="divide-y divide-slate-200 border-y border-slate-200">
                                    {BACKUP_CATEGORIES.map((cat) => {
                                        const entries = BACKUP_TABLE_REGISTRY.filter((e) => e.category === cat.id);
                                        const allSelected = entries.every((e) => exportOptions.tables.includes(e.table));
                                        const someSelected = entries.some((e) => exportOptions.tables.includes(e.table));
                                        const expanded = expandedCategories.has(cat.id);
                                        return (
                                            <div key={cat.id}>
                                                <div className="flex items-center gap-2 py-1.5">
                                                    <input
                                                        type="checkbox"
                                                        aria-label={`Όλοι οι πίνακες: ${cat.label}`}
                                                        className="h-4 w-4 shrink-0 accent-ink"
                                                        checked={allSelected}
                                                        ref={(el) => { if (el) el.indeterminate = someSelected && !allSelected; }}
                                                        onChange={(e) => toggleCategoryTables(cat.id, e.target.checked)}
                                                    />
                                                    <button
                                                        type="button"
                                                        aria-expanded={expanded}
                                                        onClick={() => setExpandedCategories((prev) => {
                                                            const next = new Set(prev);
                                                            if (next.has(cat.id)) next.delete(cat.id);
                                                            else next.add(cat.id);
                                                            return next;
                                                        })}
                                                        className="flex min-h-9 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-left transition-colors hover:bg-slate-50"
                                                    >
                                                        <span className="flex-1 text-sm font-semibold text-slate-900">{cat.label}</span>
                                                        <span className="text-xs tabular-nums text-slate-500">{formatNumber(entries.filter((e) => exportOptions.tables.includes(e.table)).length)}/{formatNumber(entries.length)}</span>
                                                        {expanded ? <ChevronDown size={16} className="text-slate-400" aria-hidden /> : <ChevronRight size={16} className="text-slate-400" aria-hidden />}
                                                    </button>
                                                </div>
                                                {expanded && (
                                                    <div className="pb-2 pl-6">
                                                        {entries.map((entry) => (
                                                            <TableCheck
                                                                key={entry.table}
                                                                label={entry.label}
                                                                count={tableStats[entry.table] !== undefined ? formatNumber(tableStats[entry.table]) : '—'}
                                                                checked={exportOptions.tables.includes(entry.table)}
                                                                onChange={(checked) => toggleExportTable(entry.table, checked)}
                                                            />
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            </section>
                        </div>
                    )}

                    {mode === 'restore' && (
                        <>
                            {!restoreData && (
                                <div className="px-5 py-10 text-center">
                                    <Upload size={28} className="mx-auto mb-3 text-slate-400" aria-hidden />
                                    {encryptedRestorePending ? (
                                        <div className="mx-auto max-w-sm space-y-3">
                                            <p className="text-sm font-semibold text-slate-900">Το backup είναι κρυπτογραφημένο</p>
                                            <input
                                                type="password"
                                                autoFocus
                                                aria-label="Κωδικός backup"
                                                value={unlockPassword}
                                                onChange={(event) => setUnlockPassword(event.target.value)}
                                                onKeyDown={(event) => { if (event.key === 'Enter') unlockRestore(); }}
                                                placeholder="Κωδικός backup"
                                                className={`${INPUT} h-11`}
                                            />
                                            {unlockError && <p role="alert" className="text-sm font-medium text-red-700">{unlockError}</p>}
                                            <Button variant="primary" onClick={unlockRestore} disabled={unlocking || unlockPassword.length < 8} className="w-full">
                                                {unlocking ? 'Έλεγχος…' : 'Ξεκλείδωμα & έλεγχος'}
                                            </Button>
                                        </div>
                                    ) : (
                                        <>
                                            <p className="mb-4 text-sm text-slate-600">Επιλέξτε αρχείο backup (.iliosbackup ή .json)</p>
                                            <Button variant="primary" onClick={onPickRestoreFile}>Επιλογή αρχείου</Button>
                                        </>
                                    )}
                                </div>
                            )}

                            {restoreData && validation && !validation.valid && (
                                <p role="alert" className="m-5 rounded-xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{validation.errors.join(' ')}</p>
                            )}

                            {restoreData && validation?.valid && (
                                <div className="divide-y divide-slate-200">
                                    <section className="p-5">
                                        <p className="text-xs font-medium text-slate-500">Αντίγραφο της</p>
                                        <p className="text-lg font-semibold tabular-nums text-slate-900">
                                            {validation.createdAt
                                                ? new Date(validation.createdAt).toLocaleString('el-GR')
                                                : 'Άγνωστη ημερομηνία'}
                                        </p>
                                        <p className="mt-0.5 text-sm text-slate-600">{validation.summary}</p>
                                        {validation.warnings.length > 0 && (
                                            <ul className="mt-3 space-y-1 rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
                                                {validation.warnings.map((w, i) => (
                                                    <li key={i} className="flex items-start gap-2"><AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden /> {w}</li>
                                                ))}
                                            </ul>
                                        )}
                                    </section>

                                    <section className="p-5">
                                        <Field label="Τρόπος επαναφοράς">
                                            <select
                                                value={restoreOptions.mode ?? 'merge'}
                                                onChange={(event) => setRestoreOptions((previous) => ({
                                                    ...previous,
                                                    mode: event.target.value as BackupRestoreOptions['mode'],
                                                }))}
                                                className={`${INPUT} font-semibold`}
                                            >
                                                {!isRestorePartial && <option value="exact">Πλήρης ακριβής αντικατάσταση</option>}
                                                <option value="merge">Ασφαλής συγχώνευση / ενημέρωση</option>
                                                <option value="replace-selected">Προχωρημένη αντικατάσταση επιλεγμένων</option>
                                            </select>
                                        </Field>
                                        {restoreImpact && (restoreImpact.destructiveTables.length ? (
                                            <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                                                <p className="flex items-start gap-2 font-semibold">
                                                    <AlertTriangle size={17} className="mt-0.5 shrink-0" aria-hidden />
                                                    Θα αντικατασταθούν {formatNumber(restoreImpact.destructiveTables.length)} πίνακες μαζί με εξαρτώμενα δεδομένα.
                                                </p>
                                                <details className="mt-1 pl-6">
                                                    <summary className="cursor-pointer text-xs font-semibold">Ποιοι πίνακες</summary>
                                                    <p className="mt-1 text-xs leading-relaxed">{restoreImpact.destructiveTables.map(tableLabel).join(', ')}</p>
                                                </details>
                                            </div>
                                        ) : (
                                            <p className="mt-3 rounded-xl bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
                                                Θα συγχωνευθούν {formatNumber(restoreImpact.applyTables.length)} πίνακες χωρίς διαγραφή υπαρχόντων δεδομένων.
                                            </p>
                                        ))}
                                        {isRestorePartial && (
                                            <p className="mt-2 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
                                                Θα αντικατασταθούν μόνο οι επιλεγμένοι πίνακες. Τα υπόλοιπα δεδομένα παραμένουν αμετάβλητα.
                                            </p>
                                        )}
                                    </section>

                                    <section className="p-5">
                                        <h3 className={GROUP_TITLE}>Επιλογές επαναφοράς</h3>
                                        <div className="divide-y divide-slate-100">
                                            <ToggleRow
                                                label="Εικόνες προϊόντων"
                                                checked={restoreOptions.includeImages}
                                                disabled={validation.imageCount === 0}
                                                onChange={(v) => setRestoreOptions((p) => ({ ...p, includeImages: v }))}
                                            />
                                            <ToggleRow
                                                label="Ρυθμίσεις σύνδεσης"
                                                checked={restoreOptions.restoreConfig}
                                                disabled={!validation.hasConfig}
                                                warning="Θα αντικαταστήσει τις τρέχουσες ρυθμίσεις σύνδεσης"
                                                onChange={(v) => setRestoreOptions((p) => ({ ...p, restoreConfig: v }))}
                                            />
                                            <ToggleRow
                                                label="Ουρά offline συγχρονισμού"
                                                checked={restoreOptions.includeSyncQueue}
                                                disabled={!validation.hasSyncQueue}
                                                onChange={(v) => setRestoreOptions((p) => ({ ...p, includeSyncQueue: v }))}
                                            />
                                            <ToggleRow
                                                label="Τοπικά extras"
                                                checked={restoreOptions.includeLocalExtras}
                                                disabled={!validation.hasExtras}
                                                onChange={(v) => setRestoreOptions((p) => ({ ...p, includeLocalExtras: v }))}
                                            />
                                        </div>
                                    </section>

                                    <section className="p-5">
                                        <h3 className={GROUP_TITLE}>Πίνακες προς επαναφορά ({formatNumber(restoreOptions.tables.length)} από {formatNumber(validation.availableTables.length)})</h3>
                                        <div className="border-t border-slate-200 pt-1">
                                            {validation.availableTables.map((table) => (
                                                <TableCheck
                                                    key={table}
                                                    label={tableLabel(table)}
                                                    count={formatNumber(validation.tableCounts[table] ?? 0)}
                                                    checked={restoreOptions.tables.includes(table)}
                                                    onChange={(checked) => toggleRestoreTable(table, checked)}
                                                />
                                            ))}
                                        </div>
                                    </section>
                                </div>
                            )}
                        </>
                    )}
                </div>

                <DialogFooter>
                    {mode === 'export' && <p className="mr-auto basis-full text-xs tabular-nums text-slate-600">{exportSummary}</p>}
                    {mode === 'restore' && restoreData && validation?.valid && restoreImpact && restoreImpact.destructiveTables.length > 0 && (
                        <p className="mr-auto min-w-0 flex-1 basis-48 text-xs font-semibold text-red-700">Τα σημερινά δεδομένα των πινάκων αυτών θα αντικατασταθούν.</p>
                    )}
                    <Button variant="quiet" onClick={onClose} className={mode === 'export' ? 'mr-auto' : ''}>Ακύρωση</Button>
                    {mode === 'export' && (
                        <>
                            <Button icon={FileText} onClick={() => handleMigrationExport('migration')} disabled={resolvedExportTables.length === 0}>Universal ERP</Button>
                            <Button icon={FileText} onClick={() => handleMigrationExport('prisma')} disabled={resolvedExportTables.length === 0}>PRISMA Win</Button>
                            <Button
                                variant="primary"
                                icon={FileJson}
                                onClick={handleRecoveryBackup}
                                disabled={resolvedExportTables.length === 0
                                    || (encryptRecovery && recoveryPassword.length < 8)
                                    || secretsNeedEncryption}
                            >
                                Recovery Backup
                            </Button>
                        </>
                    )}
                    {mode === 'restore' && restoreData && validation?.valid && (
                        <Button variant="danger" icon={Upload} onClick={handleRestore} disabled={restoreOptions.tables.length === 0}>Επαναφορά</Button>
                    )}
                </DialogFooter>
            </div>
        </div>
    );
}
