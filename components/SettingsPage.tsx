import Spinner from './ui/Spinner';
import { useRestartDraft } from '../hooks/useRestartBlocker';
import StationsPanel from './printing/StationsPanel';
import { APP_BUILD_ID, requestAppRestart } from '../lib/appUpdates';
import { formatNumber } from '../utils/numberFormat';
import { SETTINGS_TAB_KEY } from '../constants';
import PricingRulesSettings from './PricingRulesSettings';
import SilverMarketPanel from './silverMarket/SilverMarketPanel';

import React, { useCallback, useMemo, useState, useRef, useEffect } from 'react';
import { GlobalSettings, Product } from '../types';
import { Save, Settings as SettingsIcon, Check, Download, Database, RefreshCw, Trash2, Upload, Tag, AlertTriangle, Clock, Image as ImageIcon, Search, Play, CheckSquare, Coins, MonitorSmartphone, Wrench, Eye, EyeOff, WifiOff, Unplug, RotateCcw, CheckCircle2, AlertCircle } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { supabase, CLOUDFLARE_WORKER_URL, workerAuthHeaders, GEMINI_API_KEY, api, getLocalImageStoragePreference, setLocalImageStoragePreference, getConnectionSummary, clearConfiguration } from '../lib/supabase';
import { offlineDb } from '../lib/offlineDb';
import AuditLogsModal from './AuditLogsModal';
import BackupProgressModal from './BackupProgressModal';
import { useQueryClient } from '@tanstack/react-query';
import { useUI } from './UIProvider';
import { formatDecimal } from '../utils/pricingEngine';
import { downloadBlob } from '../utils/exportUtils';
import { BackupExportOptions, BackupProgress, BackupRestoreOptions } from '../lib/backupConfig';
import BackupManagerModal, { BackupExportKind } from './backup/BackupManagerModal';
import { buildCanonicalMigration } from '../lib/migrationExport';
import { createMigrationBundle, createRecoveryBundle, encryptBackupPackage, isEncryptedBackupPackage, readBackupBytes } from '../lib/backupPackage';
import DesktopPageHeader from './DesktopPageHeader';
import { useSettings } from '../hooks/api/useSettings';
import { compressImage } from '../utils/imageHelpers';
import IliosLoader from './ui/IliosLoader';
import EmptyState from './ui/EmptyState';
import { Button, DIALOG, DialogFooter, DialogHeader, IconButton, OVERLAY, SearchField, StatusPill } from './ui/kit';
import { useEscapeToClose } from '../hooks/useEscapeToClose';
import { BELOW_TAB_CONTAINER, belowTabButton } from './ui/designTokens';
import { DEFAULT_PRICING_RULES, validatePricingRules } from '../utils/pricingRules';
import { LABEL_PRINT_STORAGE_KEYS, LabelPrintSettings, readLabelPrintSettings } from '../features/printing';

const IMAGE_OPTIMIZATION_BATCH_SIZE = 100;
const IMAGE_OPTIMIZATION_SKIPPED_KEY = 'ilios:image-optimization-skipped:v1';
const IMAGE_OPTIMIZATION_HISTORY_KEY = 'ilios:image-optimization-history:v1';
const IMAGE_OPTIMIZATION_MIN_BYTES = 450 * 1024;
const IMAGE_OPTIMIZATION_MAX_EDGE = 1100;
const waitForBrowserIdle = () => new Promise(resolve => window.setTimeout(resolve, 150));

type ImageOptimizationHistoryEntry = {
    id: string;
    date: string;
    mode: string;
    checked: number;
    optimized: number;
    skipped: number;
    failed: number;
    savedMb: string;
};

type SettingsTab = 'pricing' | 'labels' | 'device' | 'data' | 'maintenance';

const SETTINGS_TABS: Array<{ id: SettingsTab; label: string; icon: LucideIcon }> = [
    { id: 'pricing', label: 'Τιμολόγηση', icon: Coins },
    { id: 'labels', label: 'Ετικέτες', icon: Tag },
    { id: 'device', label: 'Συσκευή & Σύνδεση', icon: MonitorSmartphone },
    { id: 'data', label: 'Δεδομένα & Backup', icon: Database },
    { id: 'maintenance', label: 'Συντήρηση', icon: Wrench },
];

/** Preferences that live on this device only (not in global_settings). */
type DevicePrefs = { localImages: boolean; labels: LabelPrintSettings };

const readDevicePrefs = (): DevicePrefs => ({ localImages: getLocalImageStoragePreference(), labels: readLabelPrintSettings() });

const writeDevicePrefs = (prefs: DevicePrefs) => {
    setLocalImageStoragePreference(prefs.localImages);
    localStorage.setItem(LABEL_PRINT_STORAGE_KEYS.format, prefs.labels.format);
    localStorage.setItem(LABEL_PRINT_STORAGE_KEYS.showPrice, String(prefs.labels.showPrice));
    localStorage.setItem(LABEL_PRINT_STORAGE_KEYS.priceTier, prefs.labels.priceTier);
    localStorage.setItem(LABEL_PRINT_STORAGE_KEYS.codifiedPrice, String(prefs.labels.codifiedPrice));
};

const readStoredTab = (): SettingsTab => {
    try {
        const stored = localStorage.getItem(SETTINGS_TAB_KEY);
        return SETTINGS_TABS.some(tab => tab.id === stored) ? stored as SettingsTab : 'pricing';
    } catch {
        return 'pricing';
    }
};

const isPositive = (value: number) => Number.isFinite(value) && value > 0;
const numberInputValue = (value: number) => (Number.isFinite(value) ? value : '');
const parseNumberInput = (raw: string) => (raw === '' ? NaN : Number(raw));

// ──────────────────────────────────────────────
//  Building blocks
// ──────────────────────────────────────────────

function SettingsSection({ title, description, danger = false, children }: {
    title: string; description?: string; danger?: boolean; children: React.ReactNode;
}) {
    return (
        <section className={`overflow-hidden rounded-2xl border bg-white ${danger ? 'border-red-300' : 'border-slate-200'}`}>
            <div className={`border-b px-5 py-3.5 ${danger ? 'border-red-200 bg-red-50' : 'border-slate-100'}`}>
                <h2 className={`font-display flex items-center gap-2 text-lg font-bold ${danger ? 'text-red-800' : 'text-slate-900'}`}>
                    {danger ? <AlertTriangle size={17} aria-hidden /> : null}{title}
                </h2>
                {description ? <p className={`mt-0.5 text-sm ${danger ? 'text-red-800' : 'text-slate-500'}`}>{description}</p> : null}
            </div>
            <div className="divide-y divide-slate-100">{children}</div>
        </section>
    );
}

const ROW = 'flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 py-4 sm:flex-nowrap';

function RowText({ title, description }: { title: string; description?: string }) {
    return (
        <span className="block min-w-0 flex-1 basis-56">
            <span className="block text-sm font-semibold text-slate-900">{title}</span>
            {description ? <span className="mt-0.5 block max-w-2xl text-sm leading-relaxed text-slate-500">{description}</span> : null}
        </span>
    );
}

/** One setting: its name, what it does, and its control on the right. */
function SettingRow({ title, description, control, disabled }: { title: string; description?: string; control: React.ReactNode; disabled?: boolean }) {
    return (
        <div className={`${ROW} ${disabled ? 'opacity-50' : ''}`}>
            <RowText title={title} description={description} />
            <div className="min-w-0 max-w-full shrink-0">{control}</div>
        </div>
    );
}

function NumberField({ label, name, value, unit, onChange, step = '0.01', min = 0, invalid }: {
    label: string; /** Accessible name, when the visible label alone is not unique. */ name?: string; value: number; unit: string; onChange: (value: number) => void; step?: string; min?: number; invalid?: boolean;
}) {
    return (
        <label className="block text-xs font-semibold text-slate-600">
            {label}
            <span className={`mt-1.5 flex h-10 items-center gap-2 rounded-xl border bg-white px-3 transition-colors focus-within:ring-3 ${invalid ? 'border-red-400 focus-within:border-red-500 focus-within:ring-red-500/15' : 'border-slate-200 focus-within:border-laurel-500 focus-within:ring-laurel-500/15 hover:border-slate-300'}`}>
                <input
                    type="number" min={min} step={step}
                    value={numberInputValue(value)}
                    onChange={event => onChange(parseNumberInput(event.target.value))}
                    aria-label={name}
                    aria-invalid={invalid || undefined}
                    className="h-full w-full min-w-0 bg-transparent text-right text-sm font-semibold tabular-nums text-slate-900 outline-hidden"
                />
                <span className="shrink-0 text-xs font-medium text-slate-500">{unit}</span>
            </span>
        </label>
    );
}

function ToggleRow({ title, description, checked, onChange, disabled }: {
    title: string; description?: string; checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean;
}) {
    return (
        <label className={`flex items-center justify-between gap-6 px-5 py-4 transition-colors ${disabled ? 'opacity-50' : 'cursor-pointer hover:bg-slate-50'}`}>
            <RowText title={title} description={description} />
            <span className="relative inline-flex shrink-0">
                <input type="checkbox" role="switch" className="peer sr-only" checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} />
                <span className="h-6 w-11 rounded-full bg-slate-300 transition-colors peer-checked:bg-laurel-600 peer-focus-visible:ring-3 peer-focus-visible:ring-laurel-500/40" />
                <span className="pointer-events-none absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white transition-transform peer-checked:translate-x-5" />
            </span>
        </label>
    );
}

function Segmented<T extends string>({ label, value, options, onChange, disabled }: {
    label: string; value: T; options: Array<{ value: T; label: string }>; onChange: (value: T) => void; disabled?: boolean;
}) {
    return (
        <div role="radiogroup" aria-label={label} className="inline-flex items-center gap-0.5 rounded-xl bg-slate-200/60 p-1">
            {options.map(option => (
                <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={value === option.value}
                    disabled={disabled}
                    onClick={() => onChange(option.value)}
                    className={`h-8 min-w-24 rounded-lg px-3 text-sm font-semibold transition-colors ${value === option.value ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-900'}`}
                >
                    {option.label}
                </button>
            ))}
        </div>
    );
}

function ActionRow({ icon: Icon, title, description, action, onClick, disabled, busy, status, primary, danger }: {
    icon: LucideIcon; title: string; description: string; /** Text of the button. */ action: string; onClick: () => void; disabled?: boolean; busy?: boolean; status?: React.ReactNode; primary?: boolean; danger?: boolean;
}) {
    return (
        <div className={ROW}>
            <RowText title={title} description={description} />
            <div className="flex shrink-0 items-center gap-3">
                {status}
                <Button
                    variant={primary ? 'primary' : 'secondary'}
                    onClick={onClick}
                    disabled={disabled}
                    className={danger ? 'border-red-300 text-red-700 hover:border-red-400 hover:bg-red-50' : ''}
                >
                    {busy ? <Spinner size={16} aria-hidden /> : <Icon size={16} className={primary ? 'text-laurel-700' : undefined} aria-hidden />}
                    {action}
                </Button>
            </div>
        </div>
    );
}

function InfoRow({ label, value, ok }: { label: string; value: React.ReactNode; ok?: boolean }) {
    return (
        <div className="flex items-center justify-between gap-6 px-5 py-3">
            <span className="shrink-0 text-sm text-slate-600">{label}</span>
            <span className={`flex min-w-0 items-center gap-1.5 text-sm font-semibold tabular-nums ${ok === false ? 'text-amber-800' : 'text-slate-900'}`}>
                {ok === true ? <CheckCircle2 size={15} className="shrink-0 text-emerald-600" aria-hidden /> : ok === false ? <AlertCircle size={15} className="shrink-0 text-amber-600" aria-hidden /> : null}
                <span className="truncate">{value}</span>
            </span>
        </div>
    );
}

/** Width and height of a label, with its outline to scale so an edit is easy to sanity-check. */
function LabelSize({ name, width, height, onWidth, onHeight }: {
    name: string; width: number; height: number; onWidth: (value: number) => void; onHeight: (value: number) => void;
}) {
    const valid = isPositive(width) && isPositive(height);
    const scale = valid ? Math.min(148 / width, 56 / height) : 0;
    return (
        <div className="flex flex-wrap items-center gap-4">
            <div className="flex h-16 w-40 items-center justify-center">
                {valid ? (
                    <div
                        className="rounded-xs border border-slate-400 bg-white"
                        style={{ width: Math.max(24, width * scale), height: Math.max(6, height * scale) }}
                        role="img"
                        aria-label={`Αναλογίες ετικέτας ${formatDecimal(width, 1)} × ${formatDecimal(height, 1)} mm`}
                    />
                ) : (
                    <span className="text-xs font-semibold text-red-700">Μη έγκυρες διαστάσεις</span>
                )}
            </div>
            <div className="grid w-60 grid-cols-2 gap-3">
                <NumberField label="Πλάτος" name={`${name}, πλάτος`} unit="mm" step="0.5" value={width} invalid={!isPositive(width)} onChange={onWidth} />
                <NumberField label="Ύψος" name={`${name}, ύψος`} unit="mm" step="0.5" value={height} invalid={!isPositive(height)} onChange={onHeight} />
            </div>
        </div>
    );
}

export default function SettingsPage() {
    const queryClient = useQueryClient();
    const { showToast, confirm } = useUI();
    const { data: settingsData, isLoading: loadingSettings } = useSettings();
    const fileInputRef = useRef<HTMLInputElement>(null);
    const connection = useMemo(() => getConnectionSummary(), []);

    const [activeTab, setActiveTabState] = useState<SettingsTab>(readStoredTab);
    const setActiveTab = (tab: SettingsTab) => {
        setActiveTabState(tab);
        try { localStorage.setItem(SETTINGS_TAB_KEY, tab); } catch { /* per-device convenience only */ }
    };

    const [settings, setSettings] = useState<GlobalSettings | null>(null);
    const [localGeminiKey, setLocalGeminiKey] = useState(GEMINI_API_KEY);
    const [savedGeminiKey, setSavedGeminiKey] = useState(GEMINI_API_KEY);
    const [showGeminiKey, setShowGeminiKey] = useState(false);
    const [devicePrefs, setDevicePrefs] = useState<DevicePrefs>(readDevicePrefs);
    const [isOnline, setIsOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine);
    const [pendingSyncCount, setPendingSyncCount] = useState<number | null>(null);

    useEffect(() => {
        if (settingsData && !settingsRestart.dirty) {
            settingsRestart.markSaved({ settings: settingsData, key: localGeminiKey, device: devicePrefs });
            setSettings(settingsData);
        }
    }, [settingsData]);

    const refreshPendingSyncCount = useCallback(async () => {
        try {
            setPendingSyncCount(await offlineDb.getQueueCount());
        } catch {
            setPendingSyncCount(null);
        }
    }, []);

    useEffect(() => {
        void refreshPendingSyncCount();
        const update = () => setIsOnline(navigator.onLine);
        window.addEventListener('online', update);
        window.addEventListener('offline', update);
        return () => {
            window.removeEventListener('online', update);
            window.removeEventListener('offline', update);
        };
    }, [refreshPendingSyncCount]);

    const [isSaving, setIsSaving] = useState(false);
    const [isExporting, setIsExporting] = useState(false);
    const [isMaintenanceAction, setIsMaintenanceAction] = useState(false);
    const [isAuditLogsOpen, setIsAuditLogsOpen] = useState(false);
    const [isImageOptimizationOpen, setIsImageOptimizationOpen] = useState(false);
    useEscapeToClose(() => setIsImageOptimizationOpen(false), !isImageOptimizationOpen || isMaintenanceAction);
    const [imageOptimizationFilter, setImageOptimizationFilter] = useState('');
    const [imageOptimizationPreview, setImageOptimizationPreview] = useState<Product[]>([]);
    const [selectedImageUrls, setSelectedImageUrls] = useState<Set<string>>(new Set());
    const [forceSelectedOptimization, setForceSelectedOptimization] = useState(false);
    const [imageOptimizationHistory, setImageOptimizationHistory] = useState<ImageOptimizationHistoryEntry[]>(() => {
        try {
            const stored = localStorage.getItem(IMAGE_OPTIMIZATION_HISTORY_KEY);
            const parsed = stored ? JSON.parse(stored) : [];
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    });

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
    const settingsRestart = useRestartDraft('Ρυθμίσεις', { settings: settings, key: localGeminiKey, device: devicePrefs }, { enabled: !!settings, busy: isSaving || isMaintenanceAction || isExporting });

    const filteredImageOptimizationPreview = useMemo(() => {
        const filter = imageOptimizationFilter.trim().toUpperCase();
        const filtered = filter
            ? imageOptimizationPreview.filter(product => product.sku.toUpperCase().includes(filter))
            : imageOptimizationPreview;
        return filtered.slice(0, 200);
    }, [imageOptimizationFilter, imageOptimizationPreview]);

    if (loadingSettings || !settings) {
        return <IliosLoader withHeader variant="section" detail="Ρυθμίσεις" />;
    }

    const pricingError = validatePricingRules({ ...DEFAULT_PRICING_RULES, ...settings.pricing_rules });
    const silverError = isPositive(settings.silver_price_gram) ? null : 'Η τιμή ασημιού πρέπει να είναι μεγαλύτερη του 0.';
    const labelsError = [settings.barcode_width_mm, settings.barcode_height_mm, settings.retail_barcode_width_mm, settings.retail_barcode_height_mm].every(isPositive)
        ? null
        : 'Οι διαστάσεις ετικετών πρέπει να είναι μεγαλύτερες του 0.';
    const tabErrors: Partial<Record<SettingsTab, string | null>> = { pricing: silverError || pricingError, labels: labelsError };
    const isDirty = settingsRestart.dirty;

    const updateSettings = (patch: Partial<GlobalSettings>) => setSettings({ ...settings, ...patch });
    const updateLabelPrefs = (patch: Partial<LabelPrintSettings>) => setDevicePrefs(prev => ({ ...prev, labels: { ...prev.labels, ...patch } }));

    const silverBase = settings.last_calc_silver_price;
    const silverDelta = isPositive(settings.silver_price_gram) && isPositive(silverBase)
        ? (settings.silver_price_gram - silverBase) / silverBase
        : null;

    const handleSaveSettings = async () => {
        const invalidTab = SETTINGS_TABS.find(tab => tabErrors[tab.id]);
        if (invalidTab) {
            setActiveTab(invalidTab.id);
            showToast(tabErrors[invalidTab.id]!, 'error');
            return;
        }
        setIsSaving(true);
        try {
            // Κεντρική αποθήκευση για τοπικά και απομακρυσμένα δεδομένα.
            await api.updateSettings(settings);
            writeDevicePrefs(devicePrefs);

            const keyChanged = localGeminiKey !== savedGeminiKey;
            if (keyChanged) {
                localStorage.setItem('VITE_GEMINI_API_KEY', localGeminiKey);
                setSavedGeminiKey(localGeminiKey);
            }
            settingsRestart.markSaved();
            await queryClient.invalidateQueries({ queryKey: ['settings'] });

            if (keyChanged) {
                requestAppRestart('Οι αλλαγές αποθηκεύτηκαν. Επανεκκινήστε όταν είστε έτοιμοι.');
                return;
            }
            showToast("Οι ρυθμίσεις αποθηκεύτηκαν.", 'success');
        } catch (err: any) {
            showToast(err?.message ? `Σφάλμα κατά την αποθήκευση: ${err.message}` : "Σφάλμα κατά την αποθήκευση.", 'error');
        } finally {
            setIsSaving(false);
        }
    };

    const handleDiscardChanges = () => {
        const restored = { settings: settingsData ?? settings, key: savedGeminiKey, device: readDevicePrefs() };
        setSettings(restored.settings);
        setLocalGeminiKey(restored.key);
        setDevicePrefs(restored.device);
        settingsRestart.markSaved(restored);
    };

    const handleResetConnection = async () => {
        const yes = await confirm({
            title: 'Αλλαγή σύνδεσης βάσης',
            message: 'Θα διαγραφούν από αυτή τη συσκευή τα στοιχεία σύνδεσης (βάση, κλειδί εικόνων, κλειδί Gemini) και μετά την επανεκκίνηση θα εμφανιστεί η οθόνη αρχικής ρύθμισης. Τα δεδομένα στη βάση δεν επηρεάζονται.',
            isDestructive: true,
            confirmText: 'Αλλαγή σύνδεσης'
        });
        if (yes) clearConfiguration();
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
                if (!data._manifest?.complete) {
                    const imageErrors = data._meta.failed_images.map((image) => ({ table: '_images', message: image }));
                    setBackupErrors(imageErrors);
                    throw new Error('Το πλήρες backup δεν δημιουργήθηκε επειδή απέτυχαν εικόνες.');
                }
                let packageBytes = await createRecoveryBundle(data);
                if (password) packageBytes = await encryptBackupPackage(packageBytes, password);
                const blob = new Blob([packageBytes.buffer.slice(
                    packageBytes.byteOffset,
                    packageBytes.byteOffset + packageBytes.byteLength,
                ) as ArrayBuffer], { type: 'application/octet-stream' });
                downloadBlob(blob, `ilios_erp_backup_${timestamp}.iliosbackup`);
                const meta = data._meta;
                let summary = `${formatNumber(meta.total_tables)} πίνακες, ${formatNumber(Object.values(meta.table_counts).reduce((a, b) => a + b, 0))} εγγραφές, ${formatNumber(meta.image_count)} εικόνες`;
                if (password) summary += ' · κρυπτογραφημένο';
                setBackupSummary(summary);
            } else {
                const migration = buildCanonicalMigration(data.tables);
                const bundle = createMigrationBundle(migration, { includePrisma: format === 'prisma' });
                downloadBlob(
                    new Blob([bundle.buffer.slice(bundle.byteOffset, bundle.byteOffset + bundle.byteLength) as ArrayBuffer], { type: 'application/zip' }),
                    `ilios_${format}_export_${timestamp}.zip`,
                );
                setBackupSummary(format === 'prisma'
                    ? 'Το πακέτο PRISMA Win δημιουργήθηκε με οδηγό αντιστοίχισης.'
                    : 'Το καθολικό πακέτο μεταφοράς ERP δημιουργήθηκε.');
            }
            setBackupComplete(true);
        } catch (error: any) {
            setBackupSummary(error?.message || (format === 'recovery' ? 'Σφάλμα κατά τη δημιουργία backup.' : 'Σφάλμα κατά την εξαγωγή ERP.'));
            setBackupComplete(true);
        } finally {
            setIsExporting(false);
        }
    };

    const runRestore = async (backupData: unknown, options: BackupRestoreOptions) => {
        setIsBackupManagerOpen(false);
        const isPartial = options.tables.length < Object.keys((backupData as any)?.tables ?? backupData ?? {}).length;

        const confirmed = await confirm({
            title: isPartial ? 'ΕΠΙΛΟΓΙΚΗ ΕΠΑΝΑΦΟΡΑ' : 'ΠΡΟΣΟΧΗ: ΕΠΑΝΑΦΟΡΑ BACKUP',
            message: isPartial
                ? `Θα αντικατασταθούν ${formatNumber(options.tables.length)} πίνακες. Τα υπόλοιπα δεδομένα παραμένουν.\n\nΣυνέχεια;`
                : `Αυτή η ενέργεια θα αντικαταστήσει τα δεδομένα των επιλεγμένων πινάκων.${options.restoreConfig ? '\n\nΘα αντικατασταθούν και οι ρυθμίσεις σύνδεσης.' : ''}\n\nΕίστε σίγουροι;`,
            isDestructive: true,
            confirmText: 'ΝΑΙ, ΕΠΑΝΑΦΟΡΑ',
        });
        if (!confirmed) return;

        setBackupProgress(null);
        setBackupComplete(false);
        setBackupSummary('');
        setBackupErrors([]);
        setBackupModalTitle('Επαναφορά Backup');
        setIsBackupModalOpen(true);
        setIsMaintenanceAction(true);

        try {
            if ((options.mode ?? 'merge') !== 'merge') {
                setBackupModalTitle('Safety snapshot πριν την επαναφορά');
                const safety = await api.getFullSystemExport((progress) => setBackupProgress(progress));
                if (!safety._manifest?.complete) {
                    throw new Error('Η καταστροφική επαναφορά ακυρώθηκε: δεν δημιουργήθηκε πλήρες safety snapshot.');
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
                const imgNote = result.imageFailures.length > 0 ? ` (${formatNumber(result.imageFailures.length)} εικόνες απέτυχαν)` : '';
                setBackupSummary(`Η επαναφορά ολοκληρώθηκε με ${formatNumber(result.errors.length)} προειδοποιήσεις${imgNote}.`);
            } else {
                const resetCount = result.auth?.passwordResetRequired.length ?? 0;
                setBackupSummary(resetCount > 0
                    ? `Η επαναφορά ολοκληρώθηκε. ${formatNumber(resetCount)} χρήστες πρέπει να ορίσουν νέο κωδικό μέσω του email επαναφοράς.`
                    : 'Η επαναφορά ολοκληρώθηκε επιτυχώς! Το ERP θα ανανεωθεί.');
                requestAppRestart('Οι αλλαγές αποθηκεύτηκαν. Επανεκκινήστε όταν είστε έτοιμοι.');
            }
            setBackupComplete(true);
        } catch (error: any) {
            setBackupSummary(error?.message || 'Σφάλμα κατά την επαναφορά.');
            setBackupComplete(true);
        } finally {
            setIsMaintenanceAction(false);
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
            const backupData = await readBackupBytes(bytes);
            setPendingRestoreData(backupData);
            setBackupManagerMode('restore');
            setIsBackupManagerOpen(true);
        } catch {
            showToast('Το αρχείο ή ο κωδικός backup δεν είναι έγκυρος.', 'error');
            if (fileInputRef.current) fileInputRef.current.value = '';
        }
    };

    const handleForceSync = async () => {
        setIsMaintenanceAction(true);
        try {
            const result = await api.syncOfflineData();
            if (result.wasQueueEmpty) {
                showToast("Δεν υπάρχουν εκκρεμείς αλλαγές προς συγχρονισμό.", "info");
            } else if (result.syncedCount > 0 && result.remainingCount === 0) {
                showToast(`Συγχρονίστηκαν ${formatNumber(result.syncedCount)} εκκρεμείς αλλαγές!`, "success");
                queryClient.invalidateQueries();
            } else if (result.syncedCount > 0 && result.remainingCount > 0) {
                showToast(`Συγχρονίστηκαν ${formatNumber(result.syncedCount)} αλλαγές, αλλά ${formatNumber(result.remainingCount)} παραμένουν εκκρεμείς.`, "info");
                queryClient.invalidateQueries();
            } else if (result.remainingCount > 0) {
                showToast(`Ο συγχρονισμός δεν ολοκληρώθηκε. Παραμένουν ${formatNumber(result.remainingCount)} εκκρεμείς αλλαγές.`, "error");
            } else if (result.failedCount > 0) {
                showToast("Ο συγχρονισμός ολοκληρώθηκε με απορρίψεις αλλαγών. Ελέγξτε τα μηνύματα σφάλματος.", "error");
                queryClient.invalidateQueries();
            }
        } catch (err) {
            showToast("Σφάλμα συγχρονισμού.", "error");
        } finally {
            setIsMaintenanceAction(false);
            void refreshPendingSyncCount();
        }
    };

    const handleClearSyncQueue = async () => {
        const yes = await confirm({
            title: 'Διαγραφή αλλαγών που κόλλησαν',
            message: 'Θα χαθούν ΟΛΕΣ οι αλλαγές που δεν έχουν ανέβει ακόμη. Κάντε το μόνο αν έχουν κολλήσει και δεν ανεβαίνουν.',
            isDestructive: true,
            confirmText: 'Διαγραφή'
        });
        if (yes) {
            setIsMaintenanceAction(true);
            try {
                await offlineDb.clearSyncQueue();
                await refreshPendingSyncCount();
                showToast("Οι αλλαγές που κόλλησαν διαγράφηκαν.", "success");
                requestAppRestart('Οι αλλαγές αποθηκεύτηκαν. Επανεκκινήστε όταν είστε έτοιμοι.');
            } catch (err) {
                showToast("Δεν έγινε. Δοκιμάστε ξανά.", "error");
                setIsMaintenanceAction(false);
            }
        }
    };

    const handleWipeCache = async () => {
        const yes = await confirm({
            title: 'Διαγραφή μνήμης της συσκευής',
            message: 'Θα σβηστούν ΟΛΑ όσα έχει αποθηκεύσει αυτή η συσκευή, μαζί με αλλαγές που δεν ανέβηκαν ακόμη. Χρειάζεται σύνδεση στο ίντερνετ για να φορτώσουν ξανά. Θέλετε να συνεχίσουμε;',
            isDestructive: true,
            confirmText: 'Διαγραφή'
        });
        if (yes) {
            setIsMaintenanceAction(true);
            try {
                await offlineDb.clearAll();
                showToast("Η μνήμη της συσκευής καθαρίστηκε.", "success");
                requestAppRestart('Οι αλλαγές αποθηκεύτηκαν. Επανεκκινήστε όταν είστε έτοιμοι.');
            } catch (err) {
                showToast("Δεν έγινε. Δοκιμάστε ξανά.", "error");
                setIsMaintenanceAction(false);
            }
        }
    };

    const deleteCloudImageBestEffort = async (imageUrl: string | null | undefined) => {
        if (!imageUrl || imageUrl.startsWith('data:')) return;
        try {
            const url = new URL(imageUrl);
            const fileName = decodeURIComponent(url.pathname.slice(1));
            if (!fileName) return;
            await fetch(`${CLOUDFLARE_WORKER_URL}/${encodeURIComponent(fileName)}`, {
                method: 'DELETE',
                headers: { ...(await workerAuthHeaders()) },
            });
        } catch (error) {
            console.warn('Η εκκαθάριση της παλιάς εικόνας παραλείφθηκε:', error);
        }
    };

    const uploadOptimizedCloudImage = async (blob: Blob, sku: string): Promise<string> => {
        if (!navigator.onLine) throw new Error('Η βελτιστοποίηση εικόνων απαιτεί σύνδεση στο διαδίκτυο.');

        const safeSku = sku
            .replace(/[^a-zA-Z0-9-\u0370-\u03FF]/g, '-')
            .replace(/-+/g, '-')
            .replace(/^-|-$/g, '');
        const fileName = `${safeSku.toUpperCase()}_${Date.now()}_OPT.jpg`;
        const uploadUrl = `${CLOUDFLARE_WORKER_URL}/${encodeURIComponent(fileName)}`;
        const response = await fetch(uploadUrl, {
            method: 'POST',
            mode: 'cors',
            headers: { 'Content-Type': 'image/jpeg', ...(await workerAuthHeaders()) },
            body: blob,
        });

        if (!response.ok) throw new Error(`Η μεταφόρτωση εικόνας απέτυχε: ${formatNumber(response.status)}`);
        return uploadUrl;
    };

    const updateProductImageOnly = async (sku: string, imageUrl: string) => {
        const { error } = await supabase
            .from('products')
            .update({ image_url: imageUrl })
            .eq('sku', sku);
        if (error) throw error;
    };

    const getImageDimensions = (blob: Blob): Promise<{ width: number; height: number }> => {
        return new Promise((resolve, reject) => {
            const objectUrl = URL.createObjectURL(blob);
            const img = new Image();

            img.onload = () => {
                URL.revokeObjectURL(objectUrl);
                resolve({
                    width: img.naturalWidth || img.width,
                    height: img.naturalHeight || img.height,
                });
            };

            img.onerror = () => {
                URL.revokeObjectURL(objectUrl);
                reject(new Error('Δεν ήταν δυνατή η ανάγνωση των διαστάσεων της εικόνας.'));
            };

            img.src = objectUrl;
        });
    };

    const imageNeedsOptimization = async (blob: Blob): Promise<boolean> => {
        if (blob.size >= IMAGE_OPTIMIZATION_MIN_BYTES) return true;

        const dimensions = await getImageDimensions(blob);
        return Math.max(dimensions.width, dimensions.height) > IMAGE_OPTIMIZATION_MAX_EDGE;
    };

    const getSkippedOptimizationUrls = (): Set<string> => {
        try {
            const stored = localStorage.getItem(IMAGE_OPTIMIZATION_SKIPPED_KEY);
            const urls = stored ? JSON.parse(stored) : [];
            return new Set(Array.isArray(urls) ? urls : []);
        } catch {
            return new Set();
        }
    };

    const saveSkippedOptimizationUrls = (urls: Set<string>) => {
        try {
            localStorage.setItem(
                IMAGE_OPTIMIZATION_SKIPPED_KEY,
                JSON.stringify(Array.from(urls).slice(-5000))
            );
        } catch (error) {
            console.warn('Δεν αποθηκεύτηκε η λίστα εικόνων που παραλείφθηκαν:', error);
        }
    };

    const saveImageOptimizationHistory = (entry: ImageOptimizationHistoryEntry) => {
        const next = [entry, ...imageOptimizationHistory].slice(0, 20);
        setImageOptimizationHistory(next);
        try {
            localStorage.setItem(IMAGE_OPTIMIZATION_HISTORY_KEY, JSON.stringify(next));
        } catch (error) {
            console.warn('Δεν αποθηκεύτηκε το ιστορικό βελτιστοποίησης εικόνων:', error);
        }
    };

    const getRemoteProductImages = (
        products: Product[],
        skippedUrls: Set<string>,
        options: { includeSkipped?: boolean; includeOptimized?: boolean } = {}
    ) => {
        return products.filter((product: Product) => {
            const imageUrl = product.image_url || '';
            return Boolean(imageUrl)
                && !imageUrl.startsWith('data:')
                && imageUrl.startsWith(CLOUDFLARE_WORKER_URL)
                && (options.includeOptimized || !decodeURIComponent(imageUrl).includes('_OPT.'))
                && (options.includeSkipped || !skippedUrls.has(imageUrl));
        });
    };

    const loadImageOptimizationPreview = async () => {
        setIsMaintenanceAction(true);
        try {
            const products = await api.getProducts();
            const skippedUrls = getSkippedOptimizationUrls();
            const candidates = getRemoteProductImages(products, skippedUrls, {
                includeSkipped: true,
                includeOptimized: true,
            });
            setImageOptimizationPreview(candidates);
            setSelectedImageUrls(new Set());
            showToast(`Φορτώθηκαν ${formatNumber(candidates.length)} εικόνες. Το φίλτρο SKU δουλεύει πλέον άμεσα.`, 'success');
        } catch (error) {
            console.error(error);
            showToast('Δεν φορτώθηκε η λίστα εικόνων.', 'error');
        } finally {
            setIsMaintenanceAction(false);
        }
    };

    const openImageOptimizationModal = () => {
        setIsImageOptimizationOpen(true);
        if (imageOptimizationPreview.length === 0) {
            window.setTimeout(() => {
                void loadImageOptimizationPreview();
            }, 0);
        }
    };

    const toggleSelectedImageUrl = (imageUrl: string) => {
        setSelectedImageUrls(prev => {
            const next = new Set(prev);
            if (next.has(imageUrl)) next.delete(imageUrl);
            else next.add(imageUrl);
            return next;
        });
    };

    const handleOptimizeProductImages = async (scope: 'smart' | 'selected' = 'smart') => {
        const selectedUrls = new Set(selectedImageUrls);
        const isSelectedScope = scope === 'selected';
        if (isSelectedScope && selectedUrls.size === 0) {
            showToast('Επιλέξτε πρώτα εικόνες από τη λίστα.', 'info');
            return;
        }

        const yes = await confirm({
            title: 'Βελτιστοποίηση εικόνων προϊόντων',
            message: isSelectedScope
                ? `Θα βελτιστοποιηθούν οι ${formatNumber(selectedUrls.size)} επιλεγμένες εικόνες${forceSelectedOptimization ? ', ακόμη κι αν δεν ξεπερνούν τα αυτόματα όρια' : ' με βάση τα αυτόματα όρια'}. Κρατήστε αυτό το παράθυρο ανοιχτό μέχρι να ολοκληρωθεί.`
                : `Θα ελεγχθεί όλη η βιβλιοθήκη εικόνων προϊόντων σε παρτίδες των ${formatNumber(IMAGE_OPTIMIZATION_BATCH_SIZE)}, χωρίς να χρειάζεται να πατήσετε ξανά το κουμπί. Θα αλλαχθούν μόνο όσες είναι πραγματικά βαριές ή πολύ μεγάλες σε διαστάσεις. Κρατήστε αυτό το παράθυρο ανοιχτό μέχρι να ολοκληρωθεί.`,
            confirmText: 'Βελτιστοποίηση'
        });
        if (!yes) return;

        setIsMaintenanceAction(true);
        let optimized = 0;
        let skipped = 0;
        let failed = 0;
        let savedBytes = 0;

        try {
            const skippedUrls = getSkippedOptimizationUrls();
            const products = await api.getProducts();
            const allTargets = isSelectedScope
                ? products.filter((product: Product) => product.image_url && selectedUrls.has(product.image_url))
                : getRemoteProductImages(products, skippedUrls);
            const minKb = Math.round(IMAGE_OPTIMIZATION_MIN_BYTES / 1024);

            if (allTargets.length === 0) {
                showToast('Δεν βρέθηκαν εικόνες προϊόντων στην απομακρυσμένη αποθήκευση για βελτιστοποίηση.', 'info');
                return;
            }

            showToast(`Ξεκίνησε ο έλεγχος ${formatNumber(allTargets.length)} εικόνων. Θα αλλαχθούν μόνο όσες είναι πάνω από ${formatNumber(minKb)}KB ή ${formatNumber(IMAGE_OPTIMIZATION_MAX_EDGE)}px.`, 'info');

            for (let index = 0; index < allTargets.length; index += 1) {
                const product = allTargets[index];
                try {
                    const response = await fetch(product.image_url!);
                    if (!response.ok) throw new Error(`Η λήψη εικόνας απέτυχε: ${formatNumber(response.status)}`);

                    const originalBlob = await response.blob();
                    const needsOptimization = forceSelectedOptimization && isSelectedScope ? true : await imageNeedsOptimization(originalBlob);
                    if (!needsOptimization) {
                        skipped += 1;
                        skippedUrls.add(product.image_url!);
                        continue;
                    }

                    const sourceFile = new File([originalBlob], `${product.sku}.jpg`, {
                        type: originalBlob.type || 'image/jpeg',
                    });
                    const compressedBlob = await compressImage(sourceFile);

                    if (compressedBlob.size >= originalBlob.size * 0.92) {
                        skipped += 1;
                        skippedUrls.add(product.image_url!);
                        continue;
                    }

                    const oldUrl = product.image_url;
                    const newUrl = await uploadOptimizedCloudImage(compressedBlob, product.sku);

                    await updateProductImageOnly(product.sku, newUrl);

                    optimized += 1;
                    savedBytes += Math.max(0, originalBlob.size - compressedBlob.size);
                    await deleteCloudImageBestEffort(oldUrl);
                } catch (error) {
                    failed += 1;
                    console.warn(`Η βελτιστοποίηση εικόνας απέτυχε για ${product.sku}:`, error);
                }

                const processed = index + 1;
                if (processed % IMAGE_OPTIMIZATION_BATCH_SIZE === 0 && processed < allTargets.length) {
                    saveSkippedOptimizationUrls(skippedUrls);
                    showToast(`Πρόοδος: ${formatNumber(processed)}/${formatNumber(allTargets.length)}. Βελτιστοποιήθηκαν ${formatNumber(optimized)}, παραλείφθηκαν ${formatNumber(skipped)}, απέτυχαν ${formatNumber(failed)}.`, 'info');
                    await waitForBrowserIdle();
                }
            }

            saveSkippedOptimizationUrls(skippedUrls);
            await queryClient.invalidateQueries({ queryKey: ['products'] });
            const savedMb = (savedBytes / 1024 / 1024).toFixed(1);
            saveImageOptimizationHistory({
                id: `${Date.now()}`,
                date: new Date().toISOString(),
                mode: isSelectedScope ? (forceSelectedOptimization ? 'Επιλεγμένες - αναγκαστικά' : 'Επιλεγμένες - έξυπνα') : 'Αυτόματος έλεγχος',
                checked: allTargets.length,
                optimized,
                skipped,
                failed,
                savedMb,
            });
            setSelectedImageUrls(new Set());
            setImageOptimizationPreview(prev => prev.filter(product => !product.image_url || !selectedUrls.has(product.image_url)));
            showToast(`Ολοκληρώθηκε. Βελτιστοποιήθηκαν ${formatNumber(optimized)}, παραλείφθηκαν ${formatNumber(skipped)}, απέτυχαν ${formatNumber(failed)}. Εξοικονομήθηκαν περίπου ${formatDecimal(Number(savedMb), 1)} MB.`, failed ? 'info' : 'success');
        } catch (error) {
            console.error(error);
            showToast('Η βελτιστοποίηση εικόνων απέτυχε.', 'error');
        } finally {
            setIsMaintenanceAction(false);
        }
    };

    const renderPricingTab = () => (
        <div className="space-y-5">
            <SilverMarketPanel
                savedPrice={settingsData?.silver_price_gram}
                controls={(
                    <div className="space-y-4">
                        <NumberField
                            label="Επεξεργασία τιμής προγράμματος"
                            unit="€/g"
                            step="0.001"
                            value={settings.silver_price_gram}
                            invalid={!!silverError}
                            onChange={value => updateSettings({ silver_price_gram: value })}
                        />
                        {silverError && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{silverError}</p>}
                        <div className="text-xs leading-relaxed">
                            <p className="text-slate-500">Βάση τελευταίου επανυπολογισμού</p>
                            <p className="text-sm font-semibold tabular-nums text-slate-900">{formatDecimal(silverBase, 3)} €/g</p>
                            {silverDelta !== null && (
                                <p className={`mt-1 ${Math.abs(silverDelta) < 0.0005 ? 'text-slate-500' : 'font-semibold text-amber-800'}`}>
                                    {Math.abs(silverDelta) < 0.0005 ? 'Ίδια με τη βάση του καταλόγου.' : `${silverDelta > 0 ? '+' : ''}${formatDecimal(silverDelta * 100, 1)}% σε σχέση με τη βάση. Ενημερώστε τις τιμές από την «Τιμολόγηση».`}
                                </p>
                            )}
                        </div>
                    </div>
                )}
            />

            <PricingRulesSettings settings={settings} onChange={setSettings} />
        </div>
    );

    const renderLabelsTab = () => (
        <div className="space-y-5">
            <StationsPanel />
            <SettingsSection title="Διαστάσεις ετικετών">
                <SettingRow
                    title="Ετικέτα χονδρικής"
                    description="Για κοσμήματα χονδρικής."
                    control={(
                        <LabelSize
                            name="Ετικέτα χονδρικής"
                            width={settings.barcode_width_mm}
                            height={settings.barcode_height_mm}
                            onWidth={value => updateSettings({ barcode_width_mm: value })}
                            onHeight={value => updateSettings({ barcode_height_mm: value })}
                        />
                    )}
                />
                <SettingRow
                    title="Ετικέτα λιανικής"
                    description="Για πώληση λιανικής."
                    control={(
                        <LabelSize
                            name="Ετικέτα λιανικής"
                            width={settings.retail_barcode_width_mm}
                            height={settings.retail_barcode_height_mm}
                            onWidth={value => updateSettings({ retail_barcode_width_mm: value })}
                            onHeight={value => updateSettings({ retail_barcode_height_mm: value })}
                        />
                    )}
                />
            </SettingsSection>
            {labelsError && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2.5 text-sm font-medium text-red-700">{labelsError}</p>}

            <SettingsSection
                title="Προεπιλογές εκτύπωσης"
                description="Οι αρχικές επιλογές στην Εκτύπωση ετικετών και στο Μητρώο. Ισχύουν για αυτή τη συσκευή και αλλάζουν και από την ίδια την εκτύπωση."
            >
                <SettingRow
                    title="Τύπος ετικέτας"
                    control={(
                        <Segmented
                            label="Τύπος ετικέτας"
                            value={devicePrefs.labels.format}
                            options={[{ value: 'standard', label: 'Χονδρική' }, { value: 'retail', label: 'Λιανική' }]}
                            onChange={format => updateLabelPrefs({ format })}
                        />
                    )}
                />
                <ToggleRow title="Εμφάνιση τιμής" description="Τυπώνει την τιμή πάνω στην ετικέτα." checked={devicePrefs.labels.showPrice} onChange={showPrice => updateLabelPrefs({ showPrice })} />
                <SettingRow
                    title="Τιμή που τυπώνεται"
                    disabled={!devicePrefs.labels.showPrice}
                    control={(
                        <Segmented
                            label="Τιμή που τυπώνεται"
                            value={devicePrefs.labels.priceTier}
                            disabled={!devicePrefs.labels.showPrice}
                            options={[{ value: 'wholesale', label: 'Χονδρικής' }, { value: 'retail', label: 'Λιανικής' }]}
                            onChange={priceTier => updateLabelPrefs({ priceTier })}
                        />
                    )}
                />
                <ToggleRow title="Κωδικοποιημένη τιμή" description="Τυπώνει κωδικό αντί για ποσό, π.χ. 32,20 € → 132209." checked={devicePrefs.labels.codifiedPrice} disabled={!devicePrefs.labels.showPrice} onChange={codifiedPrice => updateLabelPrefs({ codifiedPrice })} />
            </SettingsSection>
        </div>
    );

    const renderDeviceTab = () => (
        <div className="space-y-5">
            <SettingsSection title="Σύνδεση">
                <InfoRow label="Λειτουργία" value={connection.localMode ? 'Τοπική (χωρίς cloud)' : 'Cloud'} />
                {!connection.localMode && <InfoRow label="Βάση δεδομένων" value={connection.databaseHost || '—'} ok={!!connection.databaseHost} />}
                <InfoRow label="Κατάσταση δικτύου" value={isOnline ? 'Σε σύνδεση' : 'Εκτός σύνδεσης'} ok={isOnline} />
                <InfoRow label="Εκκρεμείς αλλαγές" value={pendingSyncCount === null ? '—' : formatNumber(pendingSyncCount)} ok={pendingSyncCount === null ? undefined : pendingSyncCount === 0} />
                <InfoRow label="Έκδοση εφαρμογής" value={<span className="font-mono">{APP_BUILD_ID}</span>} />
            </SettingsSection>

            <SettingsSection title="Σε αυτή τη συσκευή">
                <ToggleRow
                    title="Τοπική αποθήκευση νέων εικόνων"
                    description="Οι νέες φωτογραφίες προϊόντων αποθηκεύονται στη βάση (WebP) αντί για το cloud, μειώνοντας τις κλήσεις στο διαδίκτυο. Χωρίς σύνδεση αυτό γίνεται πάντα."
                    checked={devicePrefs.localImages}
                    onChange={localImages => setDevicePrefs(prev => ({ ...prev, localImages }))}
                />
                <SettingRow
                    title="Κλειδί Gemini API"
                    description={connection.geminiKeyFromEnv
                        ? 'Για τις λειτουργίες AI (περιγραφές, ανάλυση εικόνων). Το κλειδί ορίζεται από τη διαμόρφωση της εγκατάστασης και δεν αλλάζει από εδώ.'
                        : 'Για τις λειτουργίες AI (περιγραφές, ανάλυση εικόνων). Αποθηκεύεται μόνο σε αυτή τη συσκευή. Η αλλαγή ισχύει μετά από επανεκκίνηση.'}
                    control={connection.geminiKeyFromEnv ? (
                        <span className="text-sm font-medium text-slate-500">Από την εγκατάσταση</span>
                    ) : (
                        <span className="flex h-10 w-80 max-w-full items-center gap-1 rounded-xl border border-slate-200 bg-white pl-3 pr-1 transition-colors focus-within:border-laurel-500 focus-within:ring-3 focus-within:ring-laurel-500/15 hover:border-slate-300">
                            <input
                                type={showGeminiKey ? 'text' : 'password'}
                                value={localGeminiKey}
                                onChange={(e) => setLocalGeminiKey(e.target.value)}
                                placeholder="AIzaSy..."
                                autoComplete="off"
                                spellCheck={false}
                                aria-label="Κλειδί Gemini API"
                                className="h-full w-full min-w-0 bg-transparent font-mono text-sm text-slate-900 outline-hidden placeholder:text-slate-400"
                            />
                            <IconButton icon={showGeminiKey ? EyeOff : Eye} label={showGeminiKey ? 'Απόκρυψη κλειδιού' : 'Εμφάνιση κλειδιού'} size="sm" onClick={() => setShowGeminiKey(v => !v)} />
                        </span>
                    )}
                />
            </SettingsSection>
        </div>
    );

    const renderDataTab = () => (
        <div className="space-y-5">
            <SettingsSection title="Αντίγραφα ασφαλείας & εξαγωγή" description="Πλήρες backup για επαναφορά ή πακέτο μεταφοράς για άλλο ERP.">
                <ActionRow
                    title="Δημιουργία backup / εξαγωγή"
                    description="Επιλογή περιεχομένου, κρυπτογράφηση, ERP & PRISMA Win."
                    action="Δημιουργία"
                    icon={Download}
                    primary
                    busy={isExporting}
                    disabled={isExporting || isMaintenanceAction}
                    onClick={() => { setBackupManagerMode('export'); setIsBackupManagerOpen(true); }}
                />
                <ActionRow
                    title="Επαναφορά από backup"
                    description="Από αρχείο .iliosbackup / .json ή από αυτόματο backup. Πριν από την εφαρμογή βλέπετε τι θα αντικατασταθεί."
                    action="Επιλογή αρχείου"
                    icon={Upload}
                    disabled={isMaintenanceAction || isExporting}
                    onClick={() => fileInputRef.current?.click()}
                />
            </SettingsSection>

            <SettingsSection title="Ιστορικό">
                <ActionRow title="Ιστορικό ενεργειών" description="Ποιος άλλαξε τι και πότε στο σύστημα." action="Άνοιγμα" icon={Clock} onClick={() => setIsAuditLogsOpen(true)} />
            </SettingsSection>
        </div>
    );

    const renderMaintenanceTab = () => (
        <div className="space-y-8">
            <SettingsSection title="Εργαλεία συντήρησης" description="Ασφαλείς ενέργειες που μπορείτε να εκτελέσετε οποτεδήποτε.">
                <ActionRow
                    title="Συγχρονισμός εκκρεμοτήτων"
                    description={isOnline ? 'Ανεβάζει τώρα τις αλλαγές που περιμένουν στην ουρά.' : 'Απαιτείται σύνδεση στο διαδίκτυο.'}
                    action="Συγχρονισμός"
                    icon={isOnline ? RefreshCw : WifiOff}
                    busy={isMaintenanceAction}
                    disabled={isMaintenanceAction || !isOnline}
                    onClick={handleForceSync}
                    status={pendingSyncCount ? <StatusPill tone="warning">{formatNumber(pendingSyncCount)} σε αναμονή</StatusPill> : null}
                />
                <ActionRow
                    title="Βελτιστοποίηση εικόνων προϊόντων"
                    description="Συμπίεση βαριών εικόνων στο cloud χωρίς αλλαγή στα προϊόντα."
                    action="Άνοιγμα"
                    icon={ImageIcon}
                    disabled={isMaintenanceAction || !isOnline}
                    onClick={openImageOptimizationModal}
                />
            </SettingsSection>

            <SettingsSection
                danger
                title="Αν κάτι κολλήσει"
                description="Αλλιώς δεν χρειάζονται. Θα σας ρωτήσουμε πριν γίνει οτιδήποτε."
            >
                <ActionRow danger title="Αλλαγές που κόλλησαν" description="Σβήνει οριστικά όσες αλλαγές δεν ανέβηκαν ακόμη." action="Διαγραφή τους" icon={AlertTriangle} disabled={isMaintenanceAction} onClick={handleClearSyncQueue} />
                <ActionRow danger title="Μνήμη της συσκευής" description="Σβήνει ό,τι έχει αποθηκευτεί μόνο σε αυτή τη συσκευή και τα φορτώνει ξανά." action="Διαγραφή μνήμης" icon={Trash2} disabled={isMaintenanceAction} onClick={handleWipeCache} />
                <ActionRow danger title="Αλλαγή σύνδεσης" description="Αφαιρεί τα στοιχεία σύνδεσης από αυτή τη συσκευή." action="Αλλαγή σύνδεσης" icon={Unplug} disabled={isMaintenanceAction || isSaving} onClick={handleResetConnection} />
            </SettingsSection>
        </div>
    );

    const tabContent: Record<SettingsTab, () => React.ReactNode> = {
        pricing: renderPricingTab,
        labels: renderLabelsTab,
        device: renderDeviceTab,
        data: renderDataTab,
        maintenance: renderMaintenanceTab,
    };

    return (
        <div className="max-w-5xl mx-auto space-y-5 pb-8">
            <DesktopPageHeader
                icon={SettingsIcon}
                title="Ρυθμίσεις Συστήματος"
                below={(
                    <div role="tablist" aria-label="Ενότητες ρυθμίσεων" className={BELOW_TAB_CONTAINER}>
                        {SETTINGS_TABS.map(({ id, label, icon: TabIcon }) => (
                            <button key={id} type="button" role="tab" aria-selected={activeTab === id} onClick={() => setActiveTab(id)} className={belowTabButton(activeTab === id)}>
                                <TabIcon size={16} className={activeTab === id ? 'text-laurel-600' : undefined} aria-hidden /> {label}
                                {tabErrors[id] ? <span className="h-2 w-2 rounded-full bg-red-600" role="img" aria-label="Χρειάζεται διόρθωση" /> : null}
                            </button>
                        ))}
                    </div>
                )}
            />

            <div role="tabpanel" aria-label={SETTINGS_TABS.find(tab => tab.id === activeTab)?.label}>
                {tabContent[activeTab]()}
            </div>

            <input type="file" accept=".json,.iliosbackup" className="hidden" ref={fileInputRef} onChange={handleRestoreFilePick} />

            {isDirty && (
                <div className="sticky bottom-4 z-30 animate-in fade-in slide-in-from-bottom-2 duration-200">
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-laurel-900 p-2.5 pl-5 text-white shadow-lg">
                        <span role="status" className="flex items-center gap-2 text-sm font-semibold">
                            <span className="h-2 w-2 rounded-full bg-amber-400" aria-hidden /> Υπάρχουν μη αποθηκευμένες αλλαγές
                        </span>
                        <div className="flex items-center gap-1">
                            <button type="button" onClick={handleDiscardChanges} disabled={isSaving} className="inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold text-white/75 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-50">
                                <RotateCcw size={16} aria-hidden /> Απόρριψη
                            </button>
                            <button type="button" onClick={handleSaveSettings} disabled={isSaving} className="inline-flex h-10 items-center gap-2 rounded-xl bg-white px-5 text-sm font-semibold text-slate-900 transition-colors hover:bg-slate-200 disabled:opacity-50">
                                {isSaving ? <Spinner size={16} aria-hidden /> : <Save size={16} aria-hidden />} Αποθήκευση
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {isImageOptimizationOpen && (
                <div className={`fixed inset-0 z-220 flex items-center justify-center p-4 ${OVERLAY}`}>
                    <div role="dialog" aria-modal="true" aria-labelledby="image-optimization-title" className={`${DIALOG} h-[calc(100dvh-2rem)] w-full max-w-5xl`}>
                        <DialogHeader
                            icon={ImageIcon}
                            titleId="image-optimization-title"
                            title="Βελτιστοποίηση εικόνων προϊόντων"
                            description="Έλεγχος, επιλογή και συμπίεση εικόνων χωρίς να αλλάζουν τα προϊόντα."
                            onClose={() => setIsImageOptimizationOpen(false)}
                            closeDisabled={isMaintenanceAction}
                        />

                        <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-[minmax(0,1fr)_18rem] lg:divide-x lg:divide-slate-200 lg:overflow-hidden">
                            <div className="flex min-h-0 flex-col">
                                <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-slate-200 px-5 py-3">
                                    <SearchField value={imageOptimizationFilter} onChange={setImageOptimizationFilter} label="Φίλτρο κωδικού" placeholder="Φίλτρο SKU, π.χ. DM, KN, SK…" className="min-w-48 flex-1" />
                                    <Button icon={Search} onClick={loadImageOptimizationPreview} disabled={isMaintenanceAction}>Φόρτωση λίστας</Button>
                                </div>

                                <div className="custom-scrollbar min-h-64 flex-1 overflow-y-auto p-5">
                                    {imageOptimizationPreview.length === 0 ? (
                                        <EmptyState icon={ImageIcon} title="Φορτώστε λίστα για χειροκίνητη επιλογή." hint="Μετά τη φόρτωση, το φίλτρο SKU ενημερώνει άμεσα τη λίστα." variant="plain" />
                                    ) : filteredImageOptimizationPreview.length === 0 ? (
                                        <EmptyState icon={Search} title="Δεν βρέθηκαν εικόνες για αυτό το φίλτρο." variant="plain" />
                                    ) : (
                                        <>
                                            <p className="mb-3 text-xs tabular-nums text-slate-500">
                                                Εμφανίζονται {formatNumber(filteredImageOptimizationPreview.length)} από {formatNumber(imageOptimizationPreview.length)} εικόνες{imageOptimizationFilter.trim() ? ` για «${imageOptimizationFilter.trim().toUpperCase()}»` : ''}.
                                            </p>
                                            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                                                {filteredImageOptimizationPreview.map(product => {
                                                    const imageUrl = product.image_url || '';
                                                    const selected = selectedImageUrls.has(imageUrl);
                                                    return (
                                                        <button
                                                            key={`${product.sku}-${imageUrl}`}
                                                            type="button"
                                                            aria-pressed={selected}
                                                            onClick={() => toggleSelectedImageUrl(imageUrl)}
                                                            className={`overflow-hidden rounded-xl border bg-white text-left transition-colors ${selected ? 'border-laurel-500 ring-2 ring-laurel-500/25' : 'border-slate-200 hover:border-slate-300'}`}
                                                        >
                                                            <span className="block aspect-square overflow-hidden bg-slate-100">
                                                                <img src={imageUrl} alt={product.sku} className="h-full w-full object-cover" loading="lazy" decoding="async" />
                                                            </span>
                                                            <span className="flex items-center justify-between gap-2 p-2">
                                                                <span className="truncate font-mono text-xs font-semibold text-slate-900">{product.sku}</span>
                                                                <span className={`grid h-4 w-4 shrink-0 place-items-center rounded-sm border ${selected ? 'border-laurel-600 bg-laurel-600 text-white' : 'border-slate-300'}`} aria-hidden>
                                                                    {selected && <Check size={12} />}
                                                                </span>
                                                            </span>
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </>
                                    )}
                                </div>
                            </div>

                            <div className="custom-scrollbar min-h-0 border-t border-slate-200 lg:overflow-y-auto lg:border-t-0">
                                <div className="border-b border-slate-200 p-5">
                                    <h3 className="text-sm font-semibold text-slate-900">Κριτήρια αυτόματου ελέγχου</h3>
                                    <p className="mt-1 text-sm leading-relaxed text-slate-600">Αλλάζει μόνο εικόνες πάνω από {formatNumber(Math.round(IMAGE_OPTIMIZATION_MIN_BYTES / 1024))}KB ή με πλευρά πάνω από {formatNumber(IMAGE_OPTIMIZATION_MAX_EDGE)}px. Οι επιλεγμένες μπορούν να γίνουν αναγκαστικά.</p>
                                </div>
                                <div className="p-5">
                                    <h3 className="text-sm font-semibold text-slate-900">Ιστορικό βελτιστοποιήσεων</h3>
                                    {imageOptimizationHistory.length === 0 ? (
                                        <p className="mt-2 text-sm text-slate-500">Δεν υπάρχει ιστορικό ακόμα.</p>
                                    ) : (
                                        <ul className="mt-1 divide-y divide-slate-100">
                                            {imageOptimizationHistory.map(entry => (
                                                <li key={entry.id} className="py-3 text-xs tabular-nums text-slate-600">
                                                    <p className="flex items-baseline justify-between gap-2">
                                                        <span className="font-semibold text-slate-900">{entry.mode}</span>
                                                        <span className="shrink-0 font-semibold text-slate-900">{formatDecimal(Number(entry.savedMb), 1)} MB</span>
                                                    </p>
                                                    <p className="mt-0.5 text-slate-500">{new Date(entry.date).toLocaleString('el-GR')}</p>
                                                    <p className="mt-1">
                                                        Ελέγχθηκαν {formatNumber(entry.checked)} · έγιναν {formatNumber(entry.optimized)} · παραλείφθηκαν {formatNumber(entry.skipped)}
                                                        {entry.failed > 0 && <span className="font-semibold text-red-700"> · απέτυχαν {formatNumber(entry.failed)}</span>}
                                                    </p>
                                                </li>
                                            ))}
                                        </ul>
                                    )}
                                </div>
                            </div>
                        </div>

                        <DialogFooter>
                            <label className="mr-auto flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                                <input
                                    type="checkbox"
                                    checked={forceSelectedOptimization}
                                    onChange={(e) => setForceSelectedOptimization(e.target.checked)}
                                    className="h-4 w-4 accent-ink"
                                />
                                Αναγκαστικά για επιλεγμένες
                            </label>
                            <Button onClick={() => handleOptimizeProductImages('selected')} disabled={isMaintenanceAction || selectedImageUrls.size === 0}>
                                <CheckSquare size={16} aria-hidden /> Επιλεγμένες ({formatNumber(selectedImageUrls.size)})
                            </Button>
                            <Button variant="primary" onClick={() => handleOptimizeProductImages('smart')} disabled={isMaintenanceAction}>
                                {isMaintenanceAction ? <Spinner size={16} aria-hidden /> : <Play size={16} aria-hidden />} Αυτόματος έλεγχος
                            </Button>
                        </DialogFooter>
                    </div>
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
                    const backup = await readBackupBytes(pendingEncryptedBackup, password);
                    setPendingRestoreData(backup);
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
