import React, { useRef, useState } from 'react';
import { AlertTriangle, Clock, Download, LogOut, RefreshCw, Save, Settings, Trash2, Unplug, Upload, WifiOff } from 'lucide-react';
import { SETTINGS_TAB_KEY } from '../../constants';
import { useDeviceMaintenance } from '../../hooks/useDeviceMaintenance';
import { useSettingsDraft } from '../../hooks/useSettingsDraft';
import { requestAppRestart } from '../../lib/appUpdates';
import { BackupExportOptions, BackupProgress, BackupRestoreOptions } from '../../lib/backupConfig';
import { createMigrationBundle, createRecoveryBundle, encryptBackupPackage, isEncryptedBackupPackage, readBackupBytes } from '../../lib/backupPackage';
import { buildCanonicalMigration } from '../../lib/migrationExport';
import { api, getConnectionSummary } from '../../lib/supabase';
import { downloadBlob } from '../../utils/exportUtils';
import { formatNumber } from '../../utils/numberFormat';
import AuditLogsModal from '../AuditLogsModal';
import { useAuth } from '../AuthContext';
import BackupProgressModal from '../BackupProgressModal';
import PricingRulesSettings from '../PricingRulesSettings';
import { useUI } from '../UIProvider';
import BackupManagerModal, { BackupExportKind } from '../backup/BackupManagerModal';
import StationsPanel from '../printing/StationsPanel';
import { ConnectionInfo, DevicePreferences, LabelSettings, SilverPriceField } from '../settings/settingsSections';
import { ActionRow, FoldSection, SettingsSection } from '../settings/settingsUi';
import SilverMarketPanel from '../silverMarket/SilverMarketPanel';
import IliosLoader from '../ui/IliosLoader';
import Spinner from '../ui/Spinner';
import { Button, PageTabs, type Choice } from '../ui/kit';
import MobileScreenHeader, { MOBILE_HEADER_SURFACE } from './MobileScreenHeader';

type SettingsTab = 'pricing' | 'labels' | 'device' | 'data';

/** Four, so that all of them fit across a phone. What a desktop calls maintenance is about this device, and sits there. */
const TABS: ReadonlyArray<Choice<SettingsTab>> = [
    { value: 'pricing', label: 'Τιμές' },
    { value: 'labels', label: 'Ετικέτες' },
    { value: 'device', label: 'Συσκευή' },
    { value: 'data', label: 'Δεδομένα' },
];

/** The desktop remembers its place under the same key. */
const readStoredTab = (): SettingsTab => {
    try {
        const stored = localStorage.getItem(SETTINGS_TAB_KEY);
        if (stored === 'maintenance') return 'device';
        return TABS.find(tab => tab.value === stored)?.value ?? 'pricing';
    } catch {
        return 'pricing';
    }
};

export default function MobileSettings() {
    const { signOut, profile } = useAuth();
    const { showToast, confirm } = useUI();
    const fileInputRef = useRef<HTMLInputElement>(null);
    const bodyRef = useRef<HTMLDivElement>(null);
    const [activeTab, setActiveTab] = useState<SettingsTab>(readStoredTab);
    const [isAuditLogsOpen, setIsAuditLogsOpen] = useState(false);
    const { isOnline, pendingSyncCount, busy, setBusy, forceSync, clearSyncQueue, wipeCache, resetConnection } = useDeviceMaintenance();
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
    const {
        saved, settings, setSettings, updateSettings, geminiKey, setGeminiKey, devicePrefs, setDevicePrefs, updateLabelPrefs,
        silverError, labelsError, isDirty, isSaving, save, discard,
    } = useSettingsDraft({ busy: busy || isExporting });

    const openTab = (tab: SettingsTab) => {
        setActiveTab(tab);
        if (bodyRef.current) bodyRef.current.scrollTop = 0;
        try { localStorage.setItem(SETTINGS_TAB_KEY, tab); } catch { /* per-device convenience only */ }
    };

    /** Opens the section to correct, at the message that says what is wrong. */
    const showInvalid = (tab: SettingsTab) => {
        openTab(tab);
        requestAnimationFrame(() => bodyRef.current?.querySelector('[role="alert"]')?.scrollIntoView?.({ block: 'center' }));
    };

    const handleLogout = () => {
        localStorage.removeItem('ILIOS_LOCAL_MODE');
        signOut();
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
        setBusy(true);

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
            setBusy(false);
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

    if (!settings) return <IliosLoader withHeader variant="section" detail="Ρυθμίσεις" />;

    const renderPricing = () => (
        <>
            <SilverMarketPanel
                savedPrice={saved?.silver_price_gram}
                controls={<SilverPriceField onPhone settings={settings} error={silverError} onChange={value => updateSettings({ silver_price_gram: value })} />}
            />
            <PricingRulesSettings folded settings={settings} onChange={setSettings} />
        </>
    );

    const renderLabels = () => (
        <>
            <StationsPanel />
            <LabelSettings settings={settings} error={labelsError} onChange={updateSettings} prefs={devicePrefs.labels} onPrefsChange={updateLabelPrefs} />
        </>
    );

    const renderDevice = () => (
        <>
            <section aria-label="Λογαριασμός" className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white py-3 pl-5 pr-3">
                <div className="min-w-0 flex-1">
                    <div className="truncate text-base font-semibold text-slate-900">{profile?.full_name || 'Χρήστης'}</div>
                    <div className="truncate text-sm text-slate-500">{profile?.email}</div>
                </div>
                <Button variant="danger-quiet" icon={LogOut} className="h-11 px-3" onClick={handleLogout}>Αποσύνδεση</Button>
            </section>
            <ConnectionInfo isOnline={isOnline} pendingSyncCount={pendingSyncCount}>
                <ActionRow
                    title="Συγχρονισμός εκκρεμοτήτων"
                    description={isOnline ? 'Ανεβάζει τώρα τις αλλαγές που περιμένουν στην ουρά.' : 'Απαιτείται σύνδεση στο διαδίκτυο.'}
                    action="Συγχρονισμός"
                    icon={isOnline ? RefreshCw : WifiOff}
                    busy={busy}
                    disabled={busy || !isOnline}
                    onClick={forceSync}
                />
            </ConnectionInfo>
            <DevicePreferences
                localImages={devicePrefs.localImages}
                onLocalImagesChange={localImages => setDevicePrefs(prev => ({ ...prev, localImages }))}
                geminiKey={geminiKey}
                onGeminiKeyChange={setGeminiKey}
                geminiKeyFromEnv={getConnectionSummary().geminiKeyFromEnv}
            />
            {/* Folded: nothing here is needed on an ordinary day, and it all deletes something. */}
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                <FoldSection danger title="Αν κάτι κολλήσει" value="Θα σας ρωτήσουμε πριν γίνει οτιδήποτε">
                    <div className="divide-y divide-slate-100 border-t border-slate-100">
                        <ActionRow danger title="Αλλαγές που κόλλησαν" description="Σβήνει οριστικά όσες αλλαγές δεν ανέβηκαν ακόμη." action="Διαγραφή τους" icon={AlertTriangle} disabled={busy} onClick={clearSyncQueue} />
                        <ActionRow danger title="Μνήμη της συσκευής" description="Σβήνει ό,τι έχει αποθηκευτεί μόνο σε αυτή τη συσκευή και τα φορτώνει ξανά." action="Διαγραφή μνήμης" icon={Trash2} disabled={busy} onClick={wipeCache} />
                        <ActionRow danger title="Αλλαγή σύνδεσης" description="Αφαιρεί τα στοιχεία σύνδεσης από αυτή τη συσκευή." action="Αλλαγή σύνδεσης" icon={Unplug} disabled={busy || isSaving} onClick={resetConnection} />
                    </div>
                </FoldSection>
            </div>
        </>
    );

    const renderData = () => (
        <>
            <SettingsSection title="Αντίγραφα ασφαλείας">
                <ActionRow
                    primary
                    title="Δημιουργία backup / εξαγωγή"
                    description="Πλήρες backup για επαναφορά ή πακέτο μεταφοράς για άλλο ERP."
                    action="Δημιουργία"
                    icon={Download}
                    busy={isExporting}
                    disabled={isExporting || busy}
                    onClick={() => { setBackupManagerMode('export'); setIsBackupManagerOpen(true); }}
                />
                <ActionRow
                    title="Επαναφορά από backup"
                    description="Από αρχείο .iliosbackup ή .json. Πριν από την εφαρμογή βλέπετε τι θα αντικατασταθεί."
                    action="Επιλογή αρχείου"
                    icon={Upload}
                    disabled={isExporting || busy}
                    onClick={() => fileInputRef.current?.click()}
                />
            </SettingsSection>
            <SettingsSection title="Ιστορικό">
                <ActionRow title="Ιστορικό ενεργειών" description="Ποιος άλλαξε τι και πότε στο σύστημα." action="Άνοιγμα" icon={Clock} onClick={() => setIsAuditLogsOpen(true)} />
            </SettingsSection>
        </>
    );

    const content: Record<SettingsTab, () => React.ReactNode> = { pricing: renderPricing, labels: renderLabels, device: renderDevice, data: renderData };

    return (
        <div className="flex h-full min-h-0 flex-col bg-slate-50">
            <header className={`${MOBILE_HEADER_SURFACE} border-b-0`}>
                <MobileScreenHeader sticky={false} icon={Settings} title="Ρυθμίσεις" />
                <PageTabs<SettingsTab> label="Ενότητες ρυθμίσεων" value={activeTab} options={TABS} onChange={openTab} className="px-4 max-[359px]:gap-4! [&>button]:min-h-11" />
            </header>
            <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto">
                <div className="space-y-4 px-4 pb-6 pt-4">{content[activeTab]()}</div>
            </div>
            <input type="file" accept=".json,.iliosbackup" className="hidden" ref={fileInputRef} onChange={handleRestoreFilePick} />

            {isDirty && (
                <div className="flex shrink-0 items-center gap-2 border-t border-slate-200 bg-white px-4 py-3">
                    <span role="status" className="sr-only">Υπάρχουν μη αποθηκευμένες αλλαγές</span>
                    <Button size="lg" onClick={discard} disabled={isSaving}>Απόρριψη</Button>
                    <Button variant="primary" size="lg" className="min-w-0 flex-1" onClick={() => save(showInvalid)} disabled={isSaving}>
                        {isSaving ? <Spinner size={18} aria-hidden /> : <Save size={18} aria-hidden />} Αποθήκευση
                    </Button>
                </div>
            )}

            {isAuditLogsOpen && <AuditLogsModal onClose={() => setIsAuditLogsOpen(false)} />}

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
