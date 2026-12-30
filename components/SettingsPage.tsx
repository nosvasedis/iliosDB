import ProductPhoto from './products/ProductPhoto';
import { productTraitTest } from '../utils/skuTraits';
import Spinner from './ui/Spinner';
import StationsPanel from './printing/StationsPanel';
import { useSettingsDraft } from '../hooks/useSettingsDraft';
import { useDeviceMaintenance } from '../hooks/useDeviceMaintenance';
import { ActionRow, SettingsSection } from './settings/settingsUi';
import { ConnectionInfo, DevicePreferences, LabelSettings, SilverPriceField } from './settings/settingsSections';
import { requestAppRestart } from '../lib/appUpdates';
import { formatNumber } from '../utils/numberFormat';
import { SETTINGS_TAB_KEY } from '../constants';
import PricingRulesSettings from './PricingRulesSettings';
import SilverMarketPanel from './silverMarket/SilverMarketPanel';

import React, { useMemo, useState, useRef } from 'react';
import { Product } from '../types';
import { Save, Settings as SettingsIcon, Check, Download, Database, RefreshCw, Trash2, Upload, Tag, AlertTriangle, Clock, Image as ImageIcon, Search, Play, CheckSquare, Coins, MonitorSmartphone, Wrench, WifiOff, Unplug, RotateCcw } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { supabase, CLOUDFLARE_WORKER_URL, workerAuthHeaders, api, getConnectionSummary } from '../lib/supabase';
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
import { compressImage } from '../utils/imageHelpers';
import IliosLoader from './ui/IliosLoader';
import EmptyState from './ui/EmptyState';
import { Button, DIALOG, DialogFooter, DialogHeader, OVERLAY, SearchField, StatusPill } from './ui/kit';
import { useEscapeToClose } from '../hooks/useEscapeToClose';
import { BELOW_TAB_CONTAINER, belowTabButton } from './ui/designTokens';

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

const readStoredTab = (): SettingsTab => {
    try {
        const stored = localStorage.getItem(SETTINGS_TAB_KEY);
        return SETTINGS_TABS.some(tab => tab.id === stored) ? stored as SettingsTab : 'pricing';
    } catch {
        return 'pricing';
    }
};

export default function SettingsPage() {
    const queryClient = useQueryClient();
    const { showToast, confirm } = useUI();
    const fileInputRef = useRef<HTMLInputElement>(null);
    const connection = useMemo(() => getConnectionSummary(), []);

    const [activeTab, setActiveTabState] = useState<SettingsTab>(readStoredTab);
    const setActiveTab = (tab: SettingsTab) => {
        setActiveTabState(tab);
        try { localStorage.setItem(SETTINGS_TAB_KEY, tab); } catch { /* per-device convenience only */ }
    };

    const [isExporting, setIsExporting] = useState(false);
    const { isOnline, pendingSyncCount, busy: isMaintenanceAction, setBusy: setIsMaintenanceAction, forceSync, clearSyncQueue, wipeCache, resetConnection } = useDeviceMaintenance();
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
    const {
        saved: settingsData, settings, setSettings, updateSettings, geminiKey, setGeminiKey, devicePrefs, setDevicePrefs, updateLabelPrefs,
        pricingError, labelsError, silverError, isDirty, isSaving, save, discard,
    } = useSettingsDraft({ busy: isMaintenanceAction || isExporting });

    const filteredImageOptimizationPreview = useMemo(() => {
        const filter = imageOptimizationFilter.trim().toUpperCase();
        const filtered = filter
            ? imageOptimizationPreview.filter(product => productTraitTest(filter)?.(product) ?? product.sku.toUpperCase().includes(filter))
            : imageOptimizationPreview;
        return filtered.slice(0, 200);
    }, [imageOptimizationFilter, imageOptimizationPreview]);

    if (!settings) {
        return <IliosLoader withHeader variant="section" detail="Ρυθμίσεις" />;
    }

    const tabErrors: Partial<Record<SettingsTab, string | null>> = { pricing: pricingError, labels: labelsError };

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
                    <SilverPriceField settings={settings} error={silverError} onChange={value => updateSettings({ silver_price_gram: value })} />
                )}
            />

            <PricingRulesSettings settings={settings} onChange={setSettings} />
        </div>
    );

    const renderLabelsTab = () => (
        <div className="space-y-5">
            <StationsPanel />
            <LabelSettings settings={settings} error={labelsError} onChange={updateSettings} prefs={devicePrefs.labels} onPrefsChange={updateLabelPrefs} />
        </div>
    );

    const renderDeviceTab = () => (
        <div className="space-y-5">
            <ConnectionInfo isOnline={isOnline} pendingSyncCount={pendingSyncCount} />

            <DevicePreferences
                localImages={devicePrefs.localImages}
                onLocalImagesChange={localImages => setDevicePrefs(prev => ({ ...prev, localImages }))}
                geminiKey={geminiKey}
                onGeminiKeyChange={setGeminiKey}
                geminiKeyFromEnv={connection.geminiKeyFromEnv}
            />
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
                    onClick={forceSync}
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
                <ActionRow danger title="Αλλαγές που κόλλησαν" description="Σβήνει οριστικά όσες αλλαγές δεν ανέβηκαν ακόμη." action="Διαγραφή τους" icon={AlertTriangle} disabled={isMaintenanceAction} onClick={clearSyncQueue} />
                <ActionRow danger title="Μνήμη της συσκευής" description="Σβήνει ό,τι έχει αποθηκευτεί μόνο σε αυτή τη συσκευή και τα φορτώνει ξανά." action="Διαγραφή μνήμης" icon={Trash2} disabled={isMaintenanceAction} onClick={wipeCache} />
                <ActionRow danger title="Αλλαγή σύνδεσης" description="Αφαιρεί τα στοιχεία σύνδεσης από αυτή τη συσκευή." action="Αλλαγή σύνδεσης" icon={Unplug} disabled={isMaintenanceAction || isSaving} onClick={resetConnection} />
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
                            <button type="button" onClick={discard} disabled={isSaving} className="inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold text-white/75 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-50">
                                <RotateCcw size={16} aria-hidden /> Απόρριψη
                            </button>
                            <button type="button" onClick={() => save(setActiveTab)} disabled={isSaving} className="inline-flex h-10 items-center gap-2 rounded-xl bg-white px-5 text-sm font-semibold text-slate-900 transition-colors hover:bg-slate-200 disabled:opacity-50">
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
                                    <SearchField skuAware value={imageOptimizationFilter} onChange={setImageOptimizationFilter} label="Φίλτρο κωδικού" placeholder="Φίλτρο SKU, π.χ. DM, KN, SK…" className="min-w-48 flex-1" />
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
                                                                <ProductPhoto sku={product.sku} corner src={imageUrl} alt={product.sku} className="h-full w-full object-cover" loading="lazy" decoding="async" />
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
