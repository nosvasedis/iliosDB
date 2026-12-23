import Spinner from '../ui/Spinner';
import { useRestartDraft } from '../../hooks/useRestartBlocker';
import { requestAppRestart } from '../../lib/appUpdates';
import { formatNumber } from '../../utils/numberFormat';
import PricingRulesSettings from '../PricingRulesSettings';
import SilverMarketPanel from '../silverMarket/SilverMarketPanel';

import React, { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, GEMINI_API_KEY } from '../../lib/supabase';
import { useAuth } from '../AuthContext';
import { ChevronRight, Database, LogOut, Settings, Upload } from 'lucide-react';
import MobileScreenHeader from './MobileScreenHeader';
import { useUI } from '../UIProvider';
import { downloadBlob } from '../../utils/exportUtils';
import { BackupExportOptions, BackupProgress, BackupRestoreOptions } from '../../lib/backupConfig';
import BackupManagerModal, { BackupExportKind } from '../backup/BackupManagerModal';
import { buildCanonicalMigration } from '../../lib/migrationExport';
import { createMigrationBundle, createRecoveryBundle, encryptBackupPackage, isEncryptedBackupPackage, readBackupBytes } from '../../lib/backupPackage';
import BackupProgressModal from '../BackupProgressModal';
import IliosLoader from '../ui/IliosLoader';
import { Button, Field } from '../ui/kit';
import { FIELD_INPUT } from '../customers/customerUi';

const SECTION = 'border-y border-slate-200 bg-white px-4 py-4';
const SECTION_TITLE = 'text-base font-semibold text-slate-900';
const ACTION_ROW = 'flex min-h-14 w-full items-center gap-3 text-left text-base font-medium text-slate-900 active:bg-slate-50 disabled:opacity-50';

/** Width × height of one label, in mm. */
function LabelSize({ title, width, height, onWidth, onHeight }: { title: string; width: number; height: number; onWidth: (value: number) => void; onHeight: (value: number) => void }) {
    return (
        <div role="group" aria-label={title}>
            <h3 className="mb-2 text-sm font-medium text-slate-900">{title}</h3>
            <div className="grid grid-cols-2 gap-3">
                <Field label="Πλάτος (mm)"><input type="number" inputMode="numeric" value={Number.isFinite(width) ? width : ''} onChange={(e) => onWidth(parseInt(e.target.value))} className={`${FIELD_INPUT} text-right tabular-nums`} /></Field>
                <Field label="Ύψος (mm)"><input type="number" inputMode="numeric" value={Number.isFinite(height) ? height : ''} onChange={(e) => onHeight(parseInt(e.target.value))} className={`${FIELD_INPUT} text-right tabular-nums`} /></Field>
            </div>
        </div>
    );
}

export default function MobileSettings() {
    const { data: settings } = useQuery({ queryKey: ['settings'], queryFn: api.getSettings });
    const { signOut, profile } = useAuth();
    const { showToast, confirm } = useUI();
    const queryClient = useQueryClient();
    const isOnline = navigator.onLine;
    const fileInputRef = useRef<HTMLInputElement>(null);

    // Local state for edits
    const [localSettings, setLocalSettings] = useState<any>(null);
    const [geminiKey, setGeminiKey] = useState(GEMINI_API_KEY);
    const [isSaving, setIsSaving] = useState(false);
    const [isExporting, setIsExporting] = useState(false);

    // Backup progress modal state
    const [backupProgress, setBackupProgress] = useState<BackupProgress | null>(null);
    const [isBackupModalOpen, setIsBackupModalOpen] = useState(false);
    const [backupModalTitle, setBackupModalTitle] = useState('');
    const [backupComplete, setBackupComplete] = useState(false);
    const [backupSummary, setBackupSummary] = useState('');
    const [backupErrors, setBackupErrors] = useState<Array<{ table: string; message: string }>>([]);
    const [isBackupManagerOpen, setIsBackupManagerOpen] = useState(false);
    const [backupManagerMode, setBackupManagerMode] = useState<'export' | 'restore'>('export');
    const [pendingRestoreData, setPendingRestoreData] = useState<unknown>(null);
    const [pendingEncryptedBackup, setPendingEncryptedBackup] = useState<Uint8Array | null>(null);
    const settingsRestart = useRestartDraft('Ρυθμίσεις', { settings: localSettings, key: geminiKey }, { enabled: !!localSettings, busy: isSaving || isExporting });


    // Initialize local state when data loads
    React.useEffect(() => {
        if (settings && !settingsRestart.dirty) {
            settingsRestart.markSaved({ settings: settings, key: geminiKey });
            setLocalSettings(settings);
        }
    }, [settings]);

    const handleLogout = () => {
        localStorage.removeItem('ILIOS_LOCAL_MODE');
        signOut();
    };

    const handleLocalUpdate = (field: string, value: any) => {
        setLocalSettings((prev: any) => ({ ...prev, [field]: value }));
    };

    const handleSaveAll = async () => {
        if (!localSettings) return;
        const isPositive = (value: number) => Number.isFinite(value) && value > 0;
        if (!isPositive(localSettings.silver_price_gram)) {
            showToast('Η τιμή ασημιού πρέπει να είναι μεγαλύτερη του 0.', 'error');
            return;
        }
        if (![localSettings.barcode_width_mm, localSettings.barcode_height_mm, localSettings.retail_barcode_width_mm, localSettings.retail_barcode_height_mm].every(isPositive)) {
            showToast('Οι διαστάσεις ετικετών πρέπει να είναι μεγαλύτερες του 0.', 'error');
            return;
        }
        setIsSaving(true);
        try {
            // Use central API method for persistence (local + cloud)
            await api.updateSettings(localSettings);
            settingsRestart.markSaved();
            void queryClient.invalidateQueries({ queryKey: ['settings'] });

            if (geminiKey !== GEMINI_API_KEY) {
                localStorage.setItem('VITE_GEMINI_API_KEY', geminiKey);
                requestAppRestart('Οι αλλαγές αποθηκεύτηκαν. Επανεκκινήστε όταν είστε έτοιμοι.');
            } else {
                showToast("Οι ρυθμίσεις αποθηκεύτηκαν.", "success");
            }
        } catch (e) {
            showToast("Σφάλμα αποθήκευσης.", "error");
        } finally {
            setIsSaving(false);
        }
    };

    const runExport = async (options: BackupExportOptions, format: BackupExportKind, password?: string) => {
        setIsBackupManagerOpen(false);
        setIsExporting(true);
        setBackupProgress(null);
        setBackupComplete(false);
        setBackupSummary('');
        setBackupErrors([]);
        setBackupModalTitle(format === 'recovery' ? 'Δημιουργία Recovery Backup' : 'Εξαγωγή για ERP');
        setIsBackupModalOpen(true);
        try {
            const effectiveOptions = format === 'recovery' ? options : {
                ...options,
                includeImages: false,
                includeConfig: false,
                includeConfigSecrets: false,
                includeSyncQueue: false,
                includeLocalExtras: false,
            };
            const data = await api.getSystemExport(effectiveOptions, (p) => setBackupProgress(p));
            const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
            const failedTables = Object.entries(data._manifest?.tables ?? {})
                .filter(([, entry]) => entry.status === 'failed')
                .map(([table, entry]) => ({ table, message: entry.error ?? 'Αποτυχία εξαγωγής' }));
            if (failedTables.length) {
                setBackupErrors(failedTables);
                throw new Error('Η εξαγωγή σταμάτησε επειδή απέτυχαν πίνακες δεδομένων.');
            }

            if (format === 'recovery') {
                if (!data._manifest?.complete) throw new Error('Το πλήρες backup δεν δημιουργήθηκε επειδή απέτυχαν εικόνες.');
                let packageBytes = await createRecoveryBundle(data);
                if (password) packageBytes = await encryptBackupPackage(packageBytes, password);
                downloadBlob(
                    new Blob([packageBytes.buffer.slice(packageBytes.byteOffset, packageBytes.byteOffset + packageBytes.byteLength) as ArrayBuffer], { type: 'application/octet-stream' }),
                    `ilios_erp_mobile_backup_${timestamp}.iliosbackup`,
                );
                const meta = data._meta;
                const totalRows = Object.values(meta.table_counts).reduce((a, b) => a + b, 0);
                let summary = `${formatNumber(meta.total_tables)} πίνακες, ${formatNumber(totalRows)} εγγραφές, ${formatNumber(meta.image_count)} εικόνες`;
                if (password) summary += ' · κρυπτογραφημένο';
                setBackupSummary(summary);
            } else {
                const bundle = createMigrationBundle(buildCanonicalMigration(data.tables), { includePrisma: format === 'prisma' });
                downloadBlob(
                    new Blob([bundle.buffer.slice(bundle.byteOffset, bundle.byteOffset + bundle.byteLength) as ArrayBuffer], { type: 'application/zip' }),
                    `ilios_${format}_export_${timestamp}.zip`,
                );
                setBackupSummary(format === 'prisma' ? 'Το πακέτο PRISMA Win δημιουργήθηκε.' : 'Το πακέτο μεταφοράς ERP δημιουργήθηκε.');
            }
            setBackupComplete(true);
        } catch (error: any) {
            setBackupSummary(error?.message || 'Σφάλμα εξαγωγής.');
            setBackupComplete(true);
        } finally {
            setIsExporting(false);
        }
    };

    const runRestore = async (backupData: unknown, options: BackupRestoreOptions) => {
        setIsBackupManagerOpen(false);
        const confirmed = await confirm({
            title: 'Επαναφορά Backup',
            message: `Θα επαναφερθούν ${formatNumber(options.tables.length)} πίνακες. Συνέχεια;`,
            isDestructive: true,
            confirmText: 'Επαναφορά',
        });
        if (!confirmed) return;

        setBackupProgress(null);
        setBackupComplete(false);
        setBackupSummary('');
        setBackupErrors([]);
        setBackupModalTitle('Επαναφορά Backup');
        setIsBackupModalOpen(true);

        try {
            if ((options.mode ?? 'merge') !== 'merge') {
                setBackupModalTitle('Safety snapshot');
                const safety = await api.getFullSystemExport((progress) => setBackupProgress(progress));
                if (!safety._manifest?.complete) {
                    throw new Error('Η επαναφορά ακυρώθηκε: δεν δημιουργήθηκε πλήρες safety snapshot.');
                }
                const safetyBytes = await createRecoveryBundle(safety);
                downloadBlob(
                    new Blob([safetyBytes.buffer.slice(safetyBytes.byteOffset, safetyBytes.byteOffset + safetyBytes.byteLength) as ArrayBuffer], { type: 'application/octet-stream' }),
                    `ilios_pre_restore_${new Date().toISOString().replace(/[:.]/g, '-')}.iliosbackup`,
                );
                setBackupModalTitle('Επαναφορά Backup');
                setBackupProgress(null);
            }
            const result = await api.restoreSystem(backupData as any, {
                ...options,
                onProgress: (p) => setBackupProgress(p),
            });
            if (result.errors.length > 0) {
                setBackupErrors(result.errors);
                setBackupSummary(`Ολοκληρώθηκε με ${formatNumber(result.errors.length)} προειδοποιήσεις.`);
            } else {
                const resetCount = result.auth?.passwordResetRequired.length ?? 0;
                setBackupSummary(resetCount > 0
                    ? `Επαναφορά ολοκληρώθηκε. ${formatNumber(resetCount)} χρήστες πρέπει να αλλάξουν κωδικό μέσω email.`
                    : 'Επιτυχής επαναφορά! Ανανέωση...');
                requestAppRestart('Οι αλλαγές αποθηκεύτηκαν. Επανεκκινήστε όταν είστε έτοιμοι.');
            }
            setBackupComplete(true);
        } catch (error: any) {
            setBackupSummary(error?.message || 'Σφάλμα επαναφοράς.');
            setBackupComplete(true);
        } finally {
            setPendingRestoreData(null);
            if (fileInputRef.current) fileInputRef.current.value = '';
        }
    };

    const handleRestoreFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            const bytes = new Uint8Array(await file.arrayBuffer());
            if (isEncryptedBackupPackage(bytes)) {
                setPendingRestoreData(null);
                setPendingEncryptedBackup(bytes);
                setBackupManagerMode('restore');
                setIsBackupManagerOpen(true);
                return;
            }
            setPendingRestoreData(await readBackupBytes(bytes));
            setBackupManagerMode('restore');
            setIsBackupManagerOpen(true);
        } catch {
            showToast('Μη έγκυρο αρχείο ή κωδικός backup.', 'error');
            if (fileInputRef.current) fileInputRef.current.value = '';
        }
    };

    if (!localSettings) return <IliosLoader withHeader variant="section" detail="Ρυθμίσεις" />;

    return (
        <div className="flex h-full min-h-0 flex-col bg-slate-50">
            <MobileScreenHeader icon={Settings} title="Ρυθμίσεις" />
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto pb-6 pt-3">
                <section aria-label="Λογαριασμός" className={`${SECTION} flex items-center gap-3 py-3!`}>
                    <div className="min-w-0 flex-1">
                        <div className="truncate text-base font-semibold text-slate-900">{profile?.full_name || 'Χρήστης'}</div>
                        <div className="truncate text-sm text-slate-500">{profile?.email}</div>
                    </div>
                    <Button variant="danger-quiet" icon={LogOut} className="-mr-2 h-11 px-3" onClick={handleLogout}>Αποσύνδεση</Button>
                </section>

                <div className="px-4">
                    <SilverMarketPanel
                        savedPrice={settings?.silver_price_gram}
                        controls={(
                            <Field label="Επεξεργασία τιμής προγράμματος (€/g)">
                                <input
                                    type="number" inputMode="decimal" step="0.001"
                                    value={Number.isFinite(localSettings.silver_price_gram) ? localSettings.silver_price_gram : ''}
                                    onChange={(e) => handleLocalUpdate('silver_price_gram', e.currentTarget.valueAsNumber)}
                                    className={`${FIELD_INPUT} text-right font-semibold tabular-nums`}
                                />
                            </Field>
                        )}
                    />
                </div>

                <div className="px-4"><PricingRulesSettings settings={localSettings} onChange={setLocalSettings} /></div>

                <section className={`${SECTION} space-y-4`}>
                    <h2 className={SECTION_TITLE}>Διαστάσεις ετικετών</h2>
                    <LabelSize
                        title="Ετικέτα χονδρικής"
                        width={localSettings.barcode_width_mm}
                        height={localSettings.barcode_height_mm}
                        onWidth={(value) => handleLocalUpdate('barcode_width_mm', value)}
                        onHeight={(value) => handleLocalUpdate('barcode_height_mm', value)}
                    />
                    <LabelSize
                        title="Ετικέτα λιανικής"
                        width={localSettings.retail_barcode_width_mm}
                        height={localSettings.retail_barcode_height_mm}
                        onWidth={(value) => handleLocalUpdate('retail_barcode_width_mm', value)}
                        onHeight={(value) => handleLocalUpdate('retail_barcode_height_mm', value)}
                    />
                </section>

                <section className={SECTION}>
                    <h2 className={SECTION_TITLE}>Backup & Δεδομένα</h2>
                    <div className="mt-1 divide-y divide-slate-100">
                        <button type="button" onClick={() => { setBackupManagerMode('export'); setIsBackupManagerOpen(true); }} disabled={isExporting} className={ACTION_ROW}>
                            {isExporting ? <Spinner size={18} className="shrink-0 text-slate-500" aria-hidden /> : <Database size={18} className="shrink-0 text-slate-500" aria-hidden />}
                            <span className="flex-1">Backup & Εξαγωγή</span>
                            <ChevronRight size={18} className="shrink-0 text-slate-400" aria-hidden />
                        </button>
                        <button type="button" onClick={() => fileInputRef.current?.click()} className={ACTION_ROW}>
                            <Upload size={18} className="shrink-0 text-slate-500" aria-hidden />
                            <span className="flex-1">Επαναφορά από Backup</span>
                            <ChevronRight size={18} className="shrink-0 text-slate-400" aria-hidden />
                        </button>
                    </div>
                    <input type="file" accept=".json,.iliosbackup" className="hidden" ref={fileInputRef} onChange={handleRestoreFilePick} />
                </section>

                <section className={`${SECTION} space-y-4`}>
                    <h2 className={SECTION_TITLE}>Σύνδεση</h2>
                    <div className="flex items-center justify-between gap-3 text-sm">
                        <span className="text-slate-600">Κατάσταση δικτύου</span>
                        <span className={`inline-flex items-center gap-2 font-semibold ${isOnline ? 'text-emerald-700' : 'text-red-700'}`}>
                            <span className={`h-2 w-2 rounded-full ${isOnline ? 'bg-emerald-600' : 'bg-red-600'}`} aria-hidden /> {isOnline ? 'Σε σύνδεση' : 'Εκτός σύνδεσης'}
                        </span>
                    </div>
                    <Field label="Κλειδί Gemini API">
                        <input type="password" autoComplete="off" value={geminiKey} onChange={(e) => setGeminiKey(e.target.value)} placeholder="AIzaSy..." className={`${FIELD_INPUT} font-mono`} />
                    </Field>
                </section>
            </div>

            <div className="shrink-0 border-t border-slate-200 bg-white px-4 py-3">
                <Button variant="primary" size="lg" className="w-full" onClick={handleSaveAll} disabled={isSaving}>
                    {isSaving ? <><Spinner size={18} aria-hidden /> Αποθήκευση…</> : 'Αποθήκευση Αλλαγών'}
                </Button>
            </div>

            <BackupManagerModal
                isOpen={isBackupManagerOpen}
                mode={backupManagerMode}
                restoreData={pendingRestoreData ?? undefined}
                onClose={() => { setIsBackupManagerOpen(false); setPendingRestoreData(null); setPendingEncryptedBackup(null); }}
                onRunExport={runExport}
                onRunRestore={runRestore}
                onPickRestoreFile={() => fileInputRef.current?.click()}
                onLoadAutomaticBackup={(backup) => {
                    setPendingRestoreData(backup);
                    setPendingEncryptedBackup(null);
                    setBackupManagerMode('restore');
                }}
                encryptedRestorePending={!!pendingEncryptedBackup}
                onUnlockRestore={async (password) => {
                    if (!pendingEncryptedBackup) return;
                    setPendingRestoreData(await readBackupBytes(pendingEncryptedBackup, password));
                    setPendingEncryptedBackup(null);
                }}
            />

            <BackupProgressModal
                isOpen={isBackupModalOpen}
                title={backupModalTitle}
                progress={backupProgress}
                isComplete={backupComplete}
                summary={backupSummary}
                errors={backupErrors}
                onClose={() => setIsBackupModalOpen(false)}
            />
        </div>
    );
}
