import { skuTraitTest } from '../../utils/skuTraits';
import Spinner from '../ui/Spinner';
import { useRestartDraft, useRestartBlocker } from '../../hooks/useRestartBlocker';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Clock3,
  PackageCheck,
  Pause,
  Plus,
  ScanBarcode,
  Send,
  Trash2,
  XCircle,
} from 'lucide-react';
import type { Product, Warehouse } from '../../types';
import type {
  InventoryAvailability,
  InventoryCountBatch,
  InventoryCountSessionDraft,
  InventoryCountSessionEntry,
  InventoryCountSessionPostedEntry,
  InventoryCountSessionRecord,
  InventoryPostingBalance,
  InventoryPostingLine,
  InventoryPostingResult,
} from '../../features/inventory';
import {
  applyInventoryCountBatchResult,
  buildInventoryCountBatches,
  calculateInventoryCountProgress,
  createInventoryCountSessionDraft,
  createInventoryCountSessionDraftFromServer,
  finalizeInventoryCountSession,
  formatInventoryDateTime,
  formatInventoryInteger,
  inventoryPostingIdentityKey,
  markInventoryCountBatchFailed,
  markInventoryCountBatchSubmitting,
  mergeInventoryCountDraftEntries,
  mergeServerPostedCountEntries,
  normalizeInventorySizeInfo,
  parseInventoryCountSessionDraft,
  removeInventoryCountDraftEntry,
  serializeInventoryCountSessionDraft,
} from '../../features/inventory';
import type { SkuPickerOption } from '../../utils/skuProductPicker';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import { useUI } from '../UIProvider';
import SkuColorizedText from '../SkuColorizedText';
import EmptyState from '../ui/EmptyState';
import { Button, DIALOG, DialogFooter, DialogHeader, Field, IconButton, MetricStrip, OVERLAY, ProgressBar, SearchField, SegmentedControl, StatusPill, type Tone } from '../ui/kit';
import { ProductThumb, STOCK_INPUT, StockChange } from './ui/StockControls';
import InventoryPostingDialog from './InventoryPostingDialog';

type EntryFilter = 'all' | 'pending' | 'posted' | 'failed';
type SubmissionKind = 'next' | 'all' | 'complete' | null;

export interface InventoryCountSessionDialogProps {
  products: Product[];
  warehouses: Warehouse[];
  availability: InventoryAvailability[];
  profileId?: string;
  expectedIdentityCount: number;
  initialSelection?: SkuPickerOption | null;
  scannedSelection?: SkuPickerOption | null;
  onRequestScan: () => void;
  onConsumeScannedSelection: () => void;
  onStart: (input: {
    clientSessionId: string;
    title: string;
    reason: string;
    warehouseId: string;
  }) => Promise<{ sessionId: string; totalTargetCount: number }>;
  onPostBatch: (
    sessionId: string,
    batch: InventoryCountBatch,
  ) => Promise<InventoryPostingResult>;
  onApplyBalances: (balances: InventoryPostingBalance[]) => Promise<void> | void;
  onComplete: (session: InventoryCountSessionDraft, allowPartial: boolean) => Promise<void> | void;
  /** Active sessions recorded in the ERP, independent of this device. */
  onListActiveSessions: () => Promise<InventoryCountSessionRecord[]>;
  onLoadPostedEntries: (sessionId: string) => Promise<InventoryCountSessionPostedEntry[]>;
  onAbandon: (sessionId: string, reason: string) => Promise<void>;
  onClose: () => void;
}

interface SessionEntryView {
  identityKey: string;
  entry: InventoryCountSessionEntry;
}

interface SubmissionOutcome {
  session: InventoryCountSessionDraft;
  succeeded: boolean;
  failureMessage?: string | null;
  postedLines: number;
  displayRefreshFailed: boolean;
}

const BATCH_SIZE = 200;

function errorMessage(error: unknown): string | null {
  return error instanceof Error && error.message ? error.message : null;
}
const VISIBLE_ENTRY_LIMIT = 100;

function sessionStorageKey(profileId?: string): string {
  return `ilios:inventory:count-session:v1:${profileId || 'anonymous'}`;
}

function preferredWarehouseStorageKey(profileId?: string): string {
  return `ilios:inventory:last-warehouse:${profileId || 'anonymous'}`;
}

function getDefaultWarehouseId(warehouses: Warehouse[], profileId?: string): string {
  let saved: string | null = null;
  if (typeof window !== 'undefined') {
    try {
      saved = window.localStorage.getItem(preferredWarehouseStorageKey(profileId));
    } catch {
      saved = null;
    }
  }
  if (saved && warehouses.some((warehouse) => warehouse.id === saved)) return saved;
  return warehouses.find((warehouse) => warehouse.type === 'Central')?.id
    || warehouses[0]?.id
    || '';
}

function createSessionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

function defaultSessionReason(): string {
  return `Φυσική απογραφή αποθεμάτων ${new Date().toLocaleDateString('el-GR')}`;
}

function entryStateLabel(state: InventoryCountSessionEntry['state']): string {
  switch (state) {
    case 'draft':
      return 'Σε αναμονή υποβολής';
    case 'submitting':
      return 'Υποβάλλεται';
    case 'posted':
      return 'Καταχωρισμένη';
    case 'failed':
      return 'Χρειάζεται επανάληψη';
    default:
      return 'Άγνωστη κατάσταση';
  }
}

function entryStateTone(state: InventoryCountSessionEntry['state']): Tone {
  switch (state) {
    case 'posted':
      return 'success';
    case 'failed':
      return 'danger';
    case 'submitting':
      return 'info';
    default:
      return 'warning';
  }
}

function entryMatchesFilter(entry: InventoryCountSessionEntry, filter: EntryFilter): boolean {
  if (filter === 'posted') return entry.state === 'posted';
  if (filter === 'failed') return entry.state === 'failed';
  if (filter === 'pending') return entry.state !== 'posted';
  return true;
}

function inventorySelectionForEntry(
  entry: InventoryCountSessionEntry,
  productBySku: Map<string, Product>,
): SkuPickerOption | null {
  const product = productBySku.get(entry.productSku.toLocaleUpperCase('el-GR'));
  if (!product) return null;
  const variant = (product.variants || []).find(
    (candidate) => (candidate.suffix || '') === entry.variantSuffix,
  );
  return {
    key: `${product.sku}::${entry.variantSuffix}`,
    sku: product.sku,
    variant_suffix: entry.variantSuffix || null,
    displaySku: `${product.sku}${entry.variantSuffix}`,
    hint: variant?.description || product.description || product.category,
    product,
    variant,
  };
}

export default function InventoryCountSessionDialog({
  products,
  warehouses,
  availability,
  profileId,
  expectedIdentityCount,
  initialSelection,
  scannedSelection,
  onRequestScan,
  onConsumeScannedSelection,
  onStart,
  onPostBatch,
  onApplyBalances,
  onComplete,
  onListActiveSessions,
  onLoadPostedEntries,
  onAbandon,
  onClose,
}: InventoryCountSessionDialogProps) {
  const { confirm, showToast } = useUI();
  const storageKey = useMemo(() => sessionStorageKey(profileId), [profileId]);
  const [session, setSession] = useState<InventoryCountSessionDraft | null>(null);
  const sessionRef = useRef<InventoryCountSessionDraft | null>(null);
  const [initialized, setInitialized] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [setupTitle, setSetupTitle] = useState('Συνεδρία Απογραφής');
  const [setupReason, setSetupReason] = useState(defaultSessionReason);
  const [setupWarehouseId, setSetupWarehouseId] = useState(
    () => getDefaultWarehouseId(warehouses, profileId),
  );
  const [entryOpen, setEntryOpen] = useState(false);
  const [entrySelection, setEntrySelection] = useState<SkuPickerOption | null>(
    initialSelection || null,
  );
  const [entryFilter, setEntryFilter] = useState<EntryFilter>('all');
  const [entryQuery, setEntryQuery] = useState('');
  const [submissionKind, setSubmissionKind] = useState<SubmissionKind>(null);
  const [submissionLabel, setSubmissionLabel] = useState('');
  const [starting, setStarting] = useState(false);
  const [serverSessions, setServerSessions] = useState<InventoryCountSessionRecord[]>([]);
  const [serverNotice, setServerNotice] = useState<string | null>(null);
  const [resumingSessionId, setResumingSessionId] = useState<string | null>(null);
  const [abandonTarget, setAbandonTarget] = useState<{ id: string; name: string } | null>(null);
  const [abandonReason, setAbandonReason] = useState('');
  const [abandoning, setAbandoning] = useState(false);
    useRestartDraft('Ρύθμιση απογραφής', { setupTitle, setupReason, setupWarehouseId }, { enabled: !session });
  useRestartBlocker({ label: 'Απογραφή', dirty: !!storageError, busy: starting || !!submissionKind || abandoning || !!resumingSessionId });

  const autoOpenedInitialRef = useRef(false);
  // Latest values for the one-time initialization, so a refetch of warehouses
  // or products never resets an open session mid-count.
  const initInputsRef = useRef({ warehouses, expectedIdentityCount, onListActiveSessions, onLoadPostedEntries });
  initInputsRef.current = { warehouses, expectedIdentityCount, onListActiveSessions, onLoadPostedEntries };

  const submitting = submissionKind !== null;
  useEscapeToClose(onClose, submitting || entryOpen || abandonTarget !== null);
  useEscapeToClose(() => setAbandonTarget(null), abandonTarget === null || abandoning);

  const persistSession = useCallback((nextSession: InventoryCountSessionDraft) => {
    sessionRef.current = nextSession;
    setSession(nextSession);
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(
        storageKey,
        serializeInventoryCountSessionDraft(nextSession),
      );
      setStorageError(null);
    } catch {
      setStorageError(
        'Η συνεδρία παραμένει ανοικτή, αλλά δεν αποθηκεύτηκε τοπικά. Μην κλείσετε την εφαρμογή. Ελευθερώστε χώρο στη συσκευή και προσπαθήστε ξανά.',
      );
    }
  }, [storageKey]);

  useEffect(() => {
    let cancelled = false;
    setInitialized(false);
    setLoadError(null);
    setStorageError(null);
    setServerNotice(null);
    sessionRef.current = null;
    setSession(null);
    const inputs = initInputsRef.current;

    const initialize = async () => {
      let local: InventoryCountSessionDraft | null = null;
      if (typeof window !== 'undefined') {
        let stored: string | null = null;
        try {
          stored = window.localStorage.getItem(storageKey);
        } catch {
          setLoadError(
            'Η τοπική αποθήκευση της συσκευής δεν είναι διαθέσιμη. Οι νέες καταμετρήσεις δεν θα διατηρηθούν αν κλείσει η εφαρμογή. Ενεργοποιήστε την τοπική αποθήκευση για ασφαλή εργασία.',
          );
        }
        if (stored) {
          try {
            const parsed = parseInventoryCountSessionDraft(stored);
            local = {
              ...parsed,
              expectedIdentityCount: Math.max(
                parsed.expectedIdentityCount,
                Math.max(0, Math.trunc(inputs.expectedIdentityCount)),
              ),
            };
          } catch {
            setLoadError(
              'Η προηγούμενη τοπική συνεδρία δεν ήταν δυνατό να ανακτηθεί με ασφάλεια. Οι ήδη καταχωρισμένες παρτίδες παραμένουν στο ERP και μπορείτε να συνεχίσετε τη συνεδρία από τη λίστα ενεργών συνεδριών.',
            );
          }
        }
      }

      let active: InventoryCountSessionRecord[] | null = null;
      try {
        active = await inputs.onListActiveSessions();
      } catch {
        active = null;
      }
      if (cancelled) return;

      if (local && active) {
        const serverRecord = active.find((record) => record.id === local!.sessionId);
        if (!serverRecord) {
          // Closed on another device or by another administrator.
          try { window.localStorage.removeItem(storageKey); } catch { /* ignored */ }
          setServerNotice(
            local.status === 'completed'
              ? 'Η προηγούμενη Συνεδρία Απογραφής έχει ήδη ολοκληρωθεί στο ERP. Το τοπικό πρόχειρο αρχειοθετήθηκε.'
              : 'Η προηγούμενη Συνεδρία Απογραφής αυτής της συσκευής δεν είναι πλέον ενεργή στο ERP (ολοκληρώθηκε ή εγκαταλείφθηκε). Τα επιβεβαιωμένα υπόλοιπα παραμένουν· οι μη υποβληθείσες γραμμές του προχείρου δεν εφαρμόστηκαν.',
          );
          local = null;
        } else if (serverRecord.postedBatchCount > 0) {
          try {
            const posted = await inputs.onLoadPostedEntries(local.sessionId);
            if (cancelled) return;
            local = mergeServerPostedCountEntries(local, posted);
          } catch {
            // Keep the local draft; idempotent batch keys keep retries safe.
          }
        }
      }

      if (cancelled) return;
      setServerSessions(active || []);
      if (local) {
        sessionRef.current = local;
        setSession(local);
        setSetupTitle(local.title);
        setSetupReason(local.reason);
        setSetupWarehouseId(local.activeWarehouseId || getDefaultWarehouseId(inputs.warehouses, profileId));
        try {
          window.localStorage.setItem(storageKey, serializeInventoryCountSessionDraft(local));
        } catch { /* reported on next persist */ }
      } else {
        const busy = new Set((active || []).flatMap((record) => record.warehouseIds));
        const preferred = getDefaultWarehouseId(inputs.warehouses, profileId);
        setSetupWarehouseId(
          !busy.has(preferred)
            ? preferred
            : inputs.warehouses.find((warehouse) => !busy.has(warehouse.id))?.id || preferred,
        );
      }
      if (active === null) {
        setServerNotice((current) => current || 'Δεν ήταν δυνατός ο έλεγχος ενεργών συνεδριών στο ERP. Ελέγξτε τη σύνδεση· το τοπικό πρόχειρο παραμένει διαθέσιμο.');
      }
      setInitialized(true);
    };

    void initialize();
    return () => {
      cancelled = true;
    };
  }, [profileId, storageKey]);

  useEffect(() => {
    if (!scannedSelection) return;
    setEntrySelection(scannedSelection);
    onConsumeScannedSelection();
    if (sessionRef.current?.status === 'open') setEntryOpen(true);
  }, [onConsumeScannedSelection, scannedSelection]);

  useEffect(() => {
    if (
      !initialized
      || !session
      || session.status !== 'open'
      || !entrySelection
      || autoOpenedInitialRef.current
    ) {
      return;
    }
    autoOpenedInitialRef.current = true;
    setEntryOpen(true);
  }, [entrySelection, initialized, session]);

  const productBySku = useMemo(
    () => new Map(products.map((product) => [
      product.sku.toLocaleUpperCase('el-GR'),
      product,
    ])),
    [products],
  );
  const warehouseById = useMemo(
    () => new Map(warehouses.map((warehouse) => [warehouse.id, warehouse])),
    [warehouses],
  );
  const availabilityByIdentity = useMemo(
    () => new Map(availability.map((row) => [
      inventoryPostingIdentityKey(row),
      row,
    ])),
    [availability],
  );

  const progress = useMemo(
    () => session ? calculateInventoryCountProgress(session) : null,
    [session],
  );
  const pendingBatches = useMemo(
    () => session && session.status === 'open'
      ? buildInventoryCountBatches(session, BATCH_SIZE)
      : [],
    [session],
  );
  const explicitZeroCount = useMemo(() => {
    if (!session) return 0;
    return session.entryOrder.reduce((total, identityKey) => {
      const entry = session.entriesByIdentity[identityKey];
      return total + (entry?.quantityText === '0' ? 1 : 0);
    }, 0);
  }, [session]);

  const matchingEntryViews = useMemo<SessionEntryView[]>(() => {
    if (!session) return [];
    const normalizedQuery = entryQuery.trim().toLocaleUpperCase('el-GR');
    return [...session.entryOrder]
      .reverse()
      .flatMap((identityKey) => {
        const entry = session.entriesByIdentity[identityKey];
        if (!entry || !entryMatchesFilter(entry, entryFilter)) return [];
        const warehouseName = warehouseById.get(entry.warehouseId)?.name || '';
        const searchable = [
          entry.productSku,
          entry.variantSuffix,
          entry.sizeInfo,
          warehouseName,
        ].join(' ').toLocaleUpperCase('el-GR');
        const hasTraits = skuTraitTest(entryQuery);
        if (hasTraits ? !hasTraits({ sku: entry.productSku, suffix: entry.variantSuffix }) : normalizedQuery && !searchable.includes(normalizedQuery)) return [];
        return [{ identityKey, entry }];
      });
  }, [entryFilter, entryQuery, session, warehouseById]);

  const visibleEntries = matchingEntryViews.slice(0, VISIBLE_ENTRY_LIMIT);
  const busyWarehouseIds = useMemo(
    () => new Set(serverSessions.flatMap((record) => record.warehouseIds)),
    [serverSessions],
  );

  const seedPreferredWarehouse = useCallback((warehouseId: string | null) => {
    if (!warehouseId || typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(preferredWarehouseStorageKey(profileId), warehouseId);
    } catch {
      setStorageError(
        'Η προεπιλεγμένη αποθήκη δεν αποθηκεύτηκε στη συσκευή. Η συνεδρία παραμένει ενεργή και δεν μεταβλήθηκε κανένα απόθεμα.',
      );
    }
  }, [profileId]);

  const openEntryDialog = useCallback((selection?: SkuPickerOption | null) => {
    const current = sessionRef.current;
    if (!current || current.status !== 'open' || submitting) return;
    seedPreferredWarehouse(current.activeWarehouseId);
    setEntrySelection(selection || null);
    setEntryOpen(true);
  }, [seedPreferredWarehouse, submitting]);

  const createSession = async () => {
    const reason = setupReason.trim();
    if (!reason) {
      showToast(
        'Η συνεδρία δεν δημιουργήθηκε. Συμπληρώστε αιτιολογία που εξηγεί την απογραφή και προσπαθήστε ξανά. Δεν πραγματοποιήθηκε καμία μεταβολή.',
        'error',
      );
      return;
    }
    if (!setupWarehouseId || !warehouses.some((warehouse) => warehouse.id === setupWarehouseId)) {
      showToast(
        'Η συνεδρία δεν δημιουργήθηκε. Επιλέξτε έγκυρη προεπιλεγμένη αποθήκη και προσπαθήστε ξανά. Δεν πραγματοποιήθηκε καμία μεταβολή.',
        'error',
      );
      return;
    }

    const title = setupTitle.trim() || 'Συνεδρία Απογραφής';
    const clientSessionId = createSessionId();
    setStarting(true);
    try {
      const started = await onStart({
        clientSessionId,
        title,
        reason,
        warehouseId: setupWarehouseId,
      });
      const next = createInventoryCountSessionDraft({
        sessionId: started.sessionId,
        title,
        reason,
        activeWarehouseId: setupWarehouseId,
        expectedIdentityCount: started.totalTargetCount || expectedIdentityCount,
      });
      seedPreferredWarehouse(setupWarehouseId);
      persistSession(next);
      showToast(
        'Η Συνεδρία Απογραφής δημιουργήθηκε στο ERP και αποθηκεύεται αυτόματα και σε αυτή τη συσκευή.',
        'success',
      );
      if (entrySelection) setEntryOpen(true);
    } catch (error) {
      showToast(
        error instanceof Error
          ? error.message
          : 'Η Συνεδρία Απογραφής δεν δημιουργήθηκε. Δεν πραγματοποιήθηκε καμία μεταβολή. Ελέγξτε τη σύνδεση και δοκιμάστε ξανά.',
        'error',
      );
    } finally {
      setStarting(false);
    }
  };

  const resumeServerSession = async (record: InventoryCountSessionRecord) => {
    setResumingSessionId(record.id);
    try {
      const posted = record.postedBatchCount > 0 ? await onLoadPostedEntries(record.id) : [];
      const resumed = createInventoryCountSessionDraftFromServer({
        sessionId: record.id,
        title: record.name,
        reason: record.reason,
        activeWarehouseId: record.warehouseIds[0] || null,
        expectedIdentityCount: Math.max(record.totalTargetCount, expectedIdentityCount),
        createdAt: record.createdAt,
      }, posted);
      seedPreferredWarehouse(resumed.activeWarehouseId);
      persistSession(resumed);
      setServerNotice(null);
      showToast(
        `Η συνεδρία «${record.name}» ανακτήθηκε από το ERP με ${formatInventoryInteger(posted.length)} ήδη καταχωρισμένες γραμμές.`,
        'success',
      );
    } catch (error) {
      showToast(
        errorMessage(error) || 'Η συνεδρία δεν ανακτήθηκε. Δεν πραγματοποιήθηκε καμία μεταβολή. Ελέγξτε τη σύνδεση και δοκιμάστε ξανά.',
        'error',
      );
    } finally {
      setResumingSessionId(null);
    }
  };

  const confirmAbandon = async () => {
    if (!abandonTarget) return;
    const reason = abandonReason.trim();
    if (!reason) {
      showToast('Η αιτιολογία εγκατάλειψης είναι υποχρεωτική.', 'error');
      return;
    }
    setAbandoning(true);
    try {
      await onAbandon(abandonTarget.id, reason);
      setServerSessions((current) => current.filter((record) => record.id !== abandonTarget.id));
      if (sessionRef.current?.sessionId === abandonTarget.id) {
        sessionRef.current = null;
        setSession(null);
        try { window.localStorage.removeItem(storageKey); } catch { /* ignored */ }
      }
      showToast(
        'Η Συνεδρία Απογραφής εγκαταλείφθηκε. Οι ήδη καταχωρισμένες παρτίδες παραμένουν στο απόθεμα· οι μη υποβληθείσες γραμμές δεν εφαρμόστηκαν.',
        'success',
      );
      setAbandonTarget(null);
      setAbandonReason('');
    } catch (error) {
      showToast(
        errorMessage(error) || 'Η Συνεδρία Απογραφής δεν εγκαταλείφθηκε. Δεν πραγματοποιήθηκε καμία μεταβολή.',
        'error',
      );
    } finally {
      setAbandoning(false);
    }
  };

  const collectLines = useCallback(async (lines: InventoryPostingLine[]) => {
    const current = sessionRef.current;
    if (!current || current.status !== 'open') {
      throw new Error('Η συνεδρία απογραφής δεν είναι ανοικτή για νέες καταμετρήσεις.');
    }
    const postedTargets = new Set(
      current.entryOrder.flatMap((identityKey) => {
        const entry = current.entriesByIdentity[identityKey];
        return entry?.state === 'posted'
          ? [`${entry.productSku}\u001f${entry.variantSuffix}`]
          : [];
      }),
    );
    if (lines.some((line) => postedTargets.has(`${line.productSku}\u001f${line.variantSuffix}`))) {
      throw new Error('Το SKU ή η παραλλαγή έχει ήδη οριστικοποιηθεί σε επιβεβαιωμένη παρτίδα της συνεδρίας. Δεν μεταβλήθηκε κανένα δεδομένο. Για διορθωτική επανακαταμέτρηση ξεκινήστε νέα Συνεδρία Απογραφής.');
    }
    const inputs = lines.map((line) => {
      const normalizedSize = normalizeInventorySizeInfo(line.sizeInfo);
      const identity = { ...line, sizeInfo: normalizedSize };
      const baseline = availabilityByIdentity.get(inventoryPostingIdentityKey(identity));
      return {
        ...identity,
        baselineOnHand: baseline?.onHand ?? 0,
      };
    });
    persistSession(mergeInventoryCountDraftEntries(current, inputs));
  }, [availabilityByIdentity, persistSession]);

  const postOneBatch = useCallback(async (
    baseSession: InventoryCountSessionDraft,
    batch: InventoryCountBatch,
  ): Promise<SubmissionOutcome> => {
    const submittingSession = markInventoryCountBatchSubmitting(baseSession, batch);
    persistSession(submittingSession);

    let result: InventoryPostingResult;
    try {
      result = await onPostBatch(baseSession.sessionId, batch);
    } catch (error) {
      const failedSession = markInventoryCountBatchFailed(submittingSession, batch, undefined, errorMessage(error));
      persistSession(failedSession);
      return {
        session: failedSession,
        succeeded: false,
        failureMessage: errorMessage(error),
        postedLines: 0,
        displayRefreshFailed: false,
      };
    }

    let postedSession: InventoryCountSessionDraft;
    try {
      postedSession = applyInventoryCountBatchResult(submittingSession, batch, result);
    } catch (error) {
      const failedSession = markInventoryCountBatchFailed(submittingSession, batch, undefined, errorMessage(error));
      persistSession(failedSession);
      return {
        session: failedSession,
        succeeded: false,
        failureMessage: errorMessage(error),
        postedLines: 0,
        displayRefreshFailed: false,
      };
    }

    persistSession(postedSession);
    let displayRefreshFailed = false;
    try {
      await onApplyBalances(result.balances);
    } catch {
      displayRefreshFailed = true;
    }
    return {
      session: postedSession,
      succeeded: true,
      postedLines: result.postedCount,
      displayRefreshFailed,
    };
  }, [onApplyBalances, onPostBatch, persistSession]);

  const submitBatches = useCallback(async (
    baseSession: InventoryCountSessionDraft,
    batches: InventoryCountBatch[],
  ): Promise<SubmissionOutcome> => {
    let working = baseSession;
    let postedLines = 0;
    let displayRefreshFailed = false;

    for (let index = 0; index < batches.length; index += 1) {
      const batch = batches[index];
      setSubmissionLabel(
        `Υποβολή παρτίδας ${(index + 1).toLocaleString('el-GR')} από ${batches.length.toLocaleString('el-GR')}…`,
      );
      const outcome = await postOneBatch(working, batch);
      working = outcome.session;
      postedLines += outcome.postedLines;
      displayRefreshFailed ||= outcome.displayRefreshFailed;
      if (!outcome.succeeded) {
        return {
          session: working,
          succeeded: false,
          failureMessage: outcome.failureMessage,
          postedLines,
          displayRefreshFailed,
        };
      }
    }

    return {
      session: working,
      succeeded: true,
      postedLines,
      displayRefreshFailed,
    };
  }, [postOneBatch]);

  const notifySubmissionOutcome = (
    outcome: SubmissionOutcome,
    completedBatchCount: number,
  ) => {
    if (!outcome.succeeded) {
      showToast(
        outcome.failureMessage
          ? `${outcome.failureMessage} Οι γραμμές παραμένουν στη συνεδρία (φίλτρο «Έλεγχος»).`
          : 'Η παρτίδα δεν επιβεβαιώθηκε. Οι γραμμές παραμένουν στη συνεδρία και μπορούν να υποβληθούν ξανά με το ίδιο ασφαλές αναγνωριστικό. Ελέγξτε τη σύνδεση και δοκιμάστε ξανά.',
        'error',
      );
      return;
    }
    if (outcome.displayRefreshFailed) {
      showToast(
        'Η παρτίδα καταχωρίστηκε στη βάση, αλλά η προσωρινή προβολή δεν ανανεώθηκε πλήρως. Μην επαναλάβετε τις καταχωρισμένες γραμμές· η τελική ανανέωση της συνεδρίας θα επαναφέρει την οθόνη.',
        'warning',
      );
      return;
    }
    showToast(
      `${formatInventoryInteger(outcome.postedLines)} ${outcome.postedLines === 1 ? 'γραμμή καταχωρίστηκε' : 'γραμμές καταχωρίστηκαν'} επιτυχώς σε ${formatInventoryInteger(completedBatchCount)} ${completedBatchCount === 1 ? 'ατομική παρτίδα' : 'ατομικές παρτίδες'}.`,
      'success',
    );
  };

  const submitNextBatch = async () => {
    const current = sessionRef.current;
    const nextBatch = current ? buildInventoryCountBatches(current, BATCH_SIZE)[0] : null;
    if (!current || !nextBatch) {
      showToast('Δεν υπάρχουν εκκρεμείς έγκυρες γραμμές για υποβολή.', 'info');
      return;
    }
    setSubmissionKind('next');
    try {
      const outcome = await submitBatches(current, [nextBatch]);
      notifySubmissionOutcome(outcome, 1);
    } finally {
      setSubmissionKind(null);
      setSubmissionLabel('');
    }
  };

  const submitAllBatches = async () => {
    const current = sessionRef.current;
    const batches = current ? buildInventoryCountBatches(current, BATCH_SIZE) : [];
    if (!current || batches.length === 0) {
      showToast('Δεν υπάρχουν εκκρεμείς έγκυρες γραμμές για υποβολή.', 'info');
      return;
    }
    setSubmissionKind('all');
    try {
      const outcome = await submitBatches(current, batches);
      notifySubmissionOutcome(outcome, batches.length);
    } finally {
      setSubmissionKind(null);
      setSubmissionLabel('');
    }
  };

  const completeSession = async () => {
    let working = sessionRef.current;
    if (!working) return;
    let allowPartial = false;
    setSubmissionKind('complete');
    try {
      if (working.status === 'open') {
        const batches = buildInventoryCountBatches(working, BATCH_SIZE);
        if (batches.length > 0) {
          const outcome = await submitBatches(working, batches);
          working = outcome.session;
          if (!outcome.succeeded) {
            notifySubmissionOutcome(outcome, batches.length);
            return;
          }
          if (outcome.displayRefreshFailed) {
            showToast(
              'Οι παρτίδες καταχωρίστηκαν, αλλά η ενδιάμεση προβολή δεν ανανεώθηκε πλήρως. Εκτελείται η τελική ασφαλής ανανέωση.',
              'warning',
            );
          }
        }

        const currentProgress = calculateInventoryCountProgress(working);
        if (currentProgress.failed > 0 || currentProgress.pending > 0) {
          showToast(
            'Η συνεδρία δεν ολοκληρώθηκε. Υπάρχουν γραμμές χωρίς επιβεβαιωμένη καταχώριση. Διορθώστε ή επαναλάβετε τις αποτυχημένες γραμμές και προσπαθήστε ξανά.',
            'error',
          );
          return;
        }
        if (currentProgress.counted === 0) {
          showToast(
            'Η συνεδρία δεν ολοκληρώθηκε επειδή δεν έχει καταχωριστεί καμία καταμέτρηση. Καταμετρήστε τουλάχιστον ένα SKU ή εγκαταλείψτε τη συνεδρία.',
            'error',
          );
          return;
        }
        if (currentProgress.notCounted > 0) {
          const acceptedPartial = await confirm({
            title: 'Μερική ολοκλήρωση απογραφής',
            message: `Έχουν καταμετρηθεί ${formatInventoryInteger(currentProgress.counted)} από ${formatInventoryInteger(currentProgress.total)} SKU ή παραλλαγές. Τα υπόλοιπα ${formatInventoryInteger(currentProgress.notCounted)} διατηρούν το τρέχον Φυσικό Απόθεμα χωρίς μεταβολή. Να ολοκληρωθεί η συνεδρία ως μερική απογραφή;`,
            confirmText: 'Μερική ολοκλήρωση',
            cancelText: 'Συνέχεια καταμέτρησης',
          });
          if (!acceptedPartial) return;
          allowPartial = true;
        }
        working = finalizeInventoryCountSession(working, undefined, allowPartial);
        persistSession(working);
      }

      setSubmissionLabel('Τελική συμφωνία και ανανέωση υπολοίπων…');
      try {
        await onComplete(working, allowPartial || calculateInventoryCountProgress(working).notCounted > 0);
      } catch (error) {
        showToast(
          errorMessage(error) || 'Όλες οι παρτίδες έχουν καταχωριστεί, αλλά δεν ολοκληρώθηκε η τελική ανανέωση υπολοίπων. Δεν χάθηκε καμία καταμέτρηση. Πατήστε ξανά «Ολοκλήρωση» όταν αποκατασταθεί η σύνδεση.',
          'error',
        );
        return;
      }

      if (typeof window !== 'undefined') {
        try {
          window.localStorage.removeItem(storageKey);
        } catch {
          showToast(
            'Η απογραφή ολοκληρώθηκε, αλλά το τοπικό αρχείο ολοκλήρωσης δεν διαγράφηκε από τη συσκευή. Αν η συνεδρία εμφανιστεί ξανά, πατήστε «Ολοκλήρωση» για ασφαλή επανάληψη της τελικής ανανέωσης.',
            'warning',
          );
        }
      }
      showToast(
        'Η Συνεδρία Απογραφής ολοκληρώθηκε. Τα υπόλοιπα συμφωνήθηκαν και ανανεώθηκαν σε όλο το ERP.',
        'success',
      );
      onClose();
    } finally {
      setSubmissionKind(null);
      setSubmissionLabel('');
    }
  };

  const removeEntry = async (identityKey: string, entry: InventoryCountSessionEntry) => {
    const accepted = await confirm({
      title: 'Αφαίρεση από τη συνεδρία',
      message: `Η καταμέτρηση ${entry.productSku}${entry.variantSuffix}${entry.sizeInfo ? ` · ${entry.sizeInfo}` : ''} θα αφαιρεθεί μόνο από το τοπικό πρόχειρο. Δεν θα μεταβληθεί κανένα απόθεμα.`,
      confirmText: 'Αφαίρεση',
      cancelText: 'Διατήρηση',
      isDestructive: true,
    });
    if (!accepted) return;
    const current = sessionRef.current;
    if (!current) return;
    try {
      persistSession(removeInventoryCountDraftEntry(current, identityKey));
    } catch {
      showToast(
        'Η γραμμή δεν αφαιρέθηκε επειδή έχει ήδη καταχωριστεί. Δεν πραγματοποιήθηκε καμία μεταβολή.',
        'error',
      );
    }
  };

  const editEntry = (entry: InventoryCountSessionEntry) => {
    const selection = inventorySelectionForEntry(entry, productBySku);
    if (!selection) {
      showToast(
        'Το SKU δεν βρέθηκε στο ενεργό Μητρώο Κωδικών. Η υπάρχουσα καταμέτρηση παραμένει αμετάβλητη.',
        'error',
      );
      return;
    }
    openEntryDialog(selection);
  };

  const requestScan = () => {
    if (submitting || sessionRef.current?.status !== 'open') return;
    setEntryOpen(false);
    setEntrySelection(null);
    onRequestScan();
  };

  if (!initialized) {
    return (
      <div className={`fixed inset-0 z-450 flex items-center justify-center ${OVERLAY} p-4`}>
        <div className="flex items-center gap-3 rounded-2xl bg-white px-5 py-4 text-sm font-medium text-slate-700 shadow-2xl" role="status">
          <Spinner size={18} aria-hidden="true" />
          Ανάκτηση Συνεδρίας Απογραφής…
        </div>
      </div>
    );
  }

  const firstPendingBatchSize = pendingBatches[0]?.input.lines.length || 0;
  const statusCompleted = session?.status === 'completed';

  return (
    <>
      <div
        className={`fixed inset-0 z-450 flex items-end ${OVERLAY} sm:items-center sm:justify-center sm:p-4`}
        role="presentation"
        onMouseDown={() => {
          if (!submitting && !entryOpen) onClose();
        }}
      >
        <section
          role="dialog"
          aria-modal="true"
          aria-labelledby="inventory-count-session-title"
          className={`flex max-h-[98dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl animate-in fade-in slide-in-from-bottom-8 duration-200 sm:max-h-[calc(100dvh-2rem)] sm:rounded-3xl ${session ? 'max-w-6xl' : 'max-w-3xl'}`}
          onMouseDown={(event) => event.stopPropagation()}
        >
          <DialogHeader
            icon={ClipboardCheck}
            titleId="inventory-count-session-title"
            title={(
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {session?.title || 'Νέα Συνεδρία Απογραφής'}
                {session && (
                  <span className="font-sans font-normal"><StatusPill tone={statusCompleted ? 'success' : 'info'}>{statusCompleted ? 'Ολοκληρωμένη καταμέτρηση' : 'Ανοικτή συνεδρία'}</StatusPill></span>
                )}
              </span>
            )}
            description={session && warehouseById.get(session.activeWarehouseId || '')
              ? <span className="font-medium text-slate-700">{warehouseById.get(session.activeWarehouseId || '')?.name}</span>
              : undefined}
            onClose={onClose}
            closeDisabled={submitting}
          />

          {!session ? (
            <>
              <div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-5">
                <p className="text-sm leading-6 text-slate-600">
                  Η συνεδρία καταγράφεται στο ERP και οι μη απεσταλμένες καταμετρήσεις διατηρούνται ως ασφαλές πρόχειρο στη συσκευή. Το απόθεμα μεταβάλλεται μόνο μετά την επιτυχή υποβολή παρτίδας.
                </p>

                {(loadError || storageError || serverNotice) && (
                  <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900" role="alert">
                    <AlertTriangle size={19} className="mt-0.5 shrink-0" aria-hidden="true" />
                    <p>{loadError || storageError || serverNotice}</p>
                  </div>
                )}

                {serverSessions.length > 0 && (
                  <section aria-labelledby="active-count-sessions-title">
                    <h3 id="active-count-sessions-title" className="text-sm font-semibold text-slate-900">Ενεργές συνεδρίες στο ERP</h3>
                    <p className="mt-0.5 text-sm text-slate-500">
                      Μία αποθήκη δέχεται μόνο μία ενεργή συνεδρία. Συνεχίστε την από αυτή τη συσκευή ή εγκαταλείψτε την για να ξεκινήσετε νέα.
                    </p>
                    <ul className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200">
                      {serverSessions.map((record) => {
                        const names = record.warehouseIds.map((id) => warehouseById.get(id)?.name || 'Αποθήκη').join(', ');
                        const percent = record.totalTargetCount > 0
                          ? Math.round((record.countedTargetCount / record.totalTargetCount) * 1000) / 10
                          : 0;
                        return (
                          <li key={record.id} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center">
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-semibold text-slate-900">{names}</p>
                              <p className="truncate text-sm text-slate-600">{record.name}</p>
                              <p className="mt-0.5 text-xs text-slate-500">
                                <span className="font-mono">{record.sessionCode}</span> · από {formatInventoryDateTime(record.createdAt)}
                              </p>
                              <p className="mt-0.5 text-xs tabular-nums text-slate-500">
                                {formatInventoryInteger(record.countedTargetCount)} / {formatInventoryInteger(record.totalTargetCount)} SKU ({percent.toLocaleString('el-GR')}%) · {formatInventoryInteger(record.postedBatchCount)} παρτίδες
                              </p>
                            </div>
                            <div className="flex shrink-0 gap-2">
                              <Button
                                variant="danger-quiet"
                                size="sm"
                                icon={XCircle}
                                onClick={() => { setAbandonTarget({ id: record.id, name: record.name }); setAbandonReason(''); }}
                                disabled={resumingSessionId !== null}
                                className="max-sm:h-11"
                              >
                                Εγκατάλειψη
                              </Button>
                              <Button
                                size="sm"
                                onClick={() => resumeServerSession(record)}
                                disabled={resumingSessionId !== null}
                                className="max-sm:h-11 max-sm:flex-1"
                              >
                                {resumingSessionId === record.id ? <Spinner size={14} /> : <ClipboardCheck size={14} aria-hidden="true" />}
                                Συνέχεια
                              </Button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                )}

                <section aria-labelledby="new-count-session-title" className={serverSessions.length > 0 ? 'border-t border-slate-200 pt-5' : ''}>
                  <h3 id="new-count-session-title" className="text-sm font-semibold text-slate-900">Στοιχεία νέας συνεδρίας</h3>
                  <div className="mt-3 grid gap-4">
                    <Field
                      label="Προεπιλεγμένη αποθήκη"
                      hint="Η συνεδρία αφορά απευθείας την επιλεγμένη αποθήκη. Για άλλη αποθήκη ξεκινήστε ξεχωριστή συνεδρία· δεν απαιτείται ενδιάμεση καταχώριση στην Κεντρική Αποθήκη."
                    >
                      <select
                        value={setupWarehouseId}
                        onChange={(event) => setSetupWarehouseId(event.target.value)}
                        className={`${STOCK_INPUT} font-semibold`}
                        aria-label="Επιλογή προεπιλεγμένης αποθήκης για τη Συνεδρία Απογραφής"
                      >
                        <option value="">Επιλέξτε αποθήκη</option>
                        {warehouses.map((warehouse) => {
                          const busy = busyWarehouseIds.has(warehouse.id);
                          return (
                            <option key={warehouse.id} value={warehouse.id} disabled={busy}>
                              {warehouse.name}{busy ? ' — ενεργή συνεδρία' : ''}
                            </option>
                          );
                        })}
                      </select>
                    </Field>
                    <Field label="Τίτλος συνεδρίας">
                      <input
                        value={setupTitle}
                        onChange={(event) => setSetupTitle(event.target.value)}
                        maxLength={100}
                        placeholder="π.χ. Ετήσια Απογραφή 2026"
                        className={STOCK_INPUT}
                      />
                    </Field>
                    <Field label="Αιτιολογία απογραφής">
                      <textarea
                        value={setupReason}
                        onChange={(event) => setSetupReason(event.target.value)}
                        maxLength={500}
                        rows={3}
                        placeholder="π.χ. Ετήσια φυσική απογραφή αποθεμάτων"
                        className={`resize-none ${STOCK_INPUT}`}
                      />
                    </Field>
                  </div>
                </section>
              </div>

              <DialogFooter>
                <Button onClick={onClose}>Ακύρωση</Button>
                <Button
                  variant="primary"
                  onClick={createSession}
                  disabled={starting || !setupReason.trim() || !setupWarehouseId || busyWarehouseIds.has(setupWarehouseId)}
                  className="max-sm:flex-1"
                >
                  {starting ? <Spinner size={17} /> : <ClipboardCheck size={17} aria-hidden="true" />}
                  {starting ? 'Δημιουργία Συνεδρίας…' : 'Έναρξη Συνεδρίας'}
                </Button>
              </DialogFooter>
            </>
          ) : (
            <>
              <div className="flex-1 overflow-y-auto">
                {(storageError || statusCompleted) && (
                  <div className={`mx-4 mt-4 flex items-start gap-3 rounded-xl border p-4 text-sm leading-6 sm:mx-5 ${
                    statusCompleted
                      ? 'border-sky-200 bg-sky-50 text-sky-900'
                      : 'border-amber-200 bg-amber-50 text-amber-900'
                  }`} role={storageError ? 'alert' : 'status'}>
                    {statusCompleted
                      ? <CheckCircle2 size={19} className="mt-0.5 shrink-0" aria-hidden="true" />
                      : <AlertTriangle size={19} className="mt-0.5 shrink-0" aria-hidden="true" />}
                    <p>
                      {statusCompleted
                        ? 'Οι καταμετρήσεις έχουν καταχωριστεί. Απομένει η τελική συμφωνία και ανανέωση της οθόνης· πατήστε «Ολοκλήρωση».'
                        : storageError}
                    </p>
                  </div>
                )}

                <section className="grid gap-4 p-4 sm:p-5" aria-labelledby="count-session-progress-title">
                  <MetricStrip
                    label="Σύνολα συνεδρίας"
                    items={[
                      { id: 'counted', label: 'Καταμετρημένες', value: <>{formatInventoryInteger(progress?.counted || 0)}<span className="text-sm font-medium text-slate-500"> / {formatInventoryInteger(progress?.total || 0)}</span></> },
                      { id: 'pending', label: 'Σε αναμονή', value: formatInventoryInteger(progress?.pending || 0), tone: (progress?.pending || 0) > 0 ? 'warning' : 'neutral' },
                      { id: 'posted', label: 'Καταχωρισμένες', value: formatInventoryInteger(progress?.posted || 0) },
                      { id: 'zero', label: 'Ρητές μηδενικές', value: formatInventoryInteger(explicitZeroCount) },
                      { id: 'failed', label: 'Χρειάζονται έλεγχο', value: formatInventoryInteger(progress?.failed || 0), tone: (progress?.failed || 0) > 0 ? 'danger' : 'neutral' },
                    ]}
                  />
                  <div>
                    <h3 id="count-session-progress-title" className="sr-only">Πρόοδος Συνεδρίας</h3>
                    <div className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
                      <div>
                        <div className="mb-1.5 flex items-center justify-between text-xs font-medium tabular-nums text-slate-600">
                          <span>Καταμέτρηση</span>
                          <span>{(progress?.countedPercentage || 0).toLocaleString('el-GR')}%</span>
                        </div>
                        <ProgressBar tone="info" value={progress?.countedPercentage || 0} label={`Πρόοδος καταμέτρησης ${(progress?.countedPercentage || 0).toLocaleString('el-GR')}%`} />
                      </div>
                      <div>
                        <div className="mb-1.5 flex items-center justify-between text-xs font-medium tabular-nums text-slate-600">
                          <span>Επιβεβαιωμένη καταχώριση</span>
                          <span>{(progress?.postedPercentage || 0).toLocaleString('el-GR')}%</span>
                        </div>
                        <ProgressBar value={progress?.postedPercentage || 0} label={`Πρόοδος επιβεβαιωμένης καταχώρισης ${(progress?.postedPercentage || 0).toLocaleString('el-GR')}%`} />
                      </div>
                    </div>
                    <p className="mt-2 text-xs text-slate-500">
                      {progress?.label}. {formatInventoryInteger(pendingBatches.length)} {pendingBatches.length === 1 ? 'εκκρεμής παρτίδα' : 'εκκρεμείς παρτίδες'}. Τελευταία αποθήκευση {formatInventoryDateTime(session.updatedAt)}.
                    </p>
                  </div>
                </section>

                <section className="border-t border-slate-200" aria-labelledby="count-session-entries-title">
                  <div className="border-b border-slate-200 p-4 sm:p-5">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <h3 id="count-session-entries-title" className="font-display text-lg font-bold text-slate-900">Καταμετρήσεις συνεδρίας</h3>
                        <p className="mt-0.5 text-sm text-slate-500">
                          Η επανακαταμέτρηση της ίδιας ταυτότητας SKU, μεγέθους και αποθήκης ενημερώνει το πρόχειρο χωρίς διπλοεγγραφή.
                        </p>
                      </div>
                      {!statusCompleted && (
                        <div className="flex shrink-0 gap-2">
                          <Button icon={ScanBarcode} onClick={requestScan} disabled={submitting} className="max-sm:h-12 max-sm:flex-1">Σάρωση SKU</Button>
                          <Button icon={Plus} onClick={() => openEntryDialog(null)} disabled={submitting} className="max-sm:h-12 max-sm:flex-1">Καταμέτρηση SKU</Button>
                        </div>
                      )}
                    </div>

                    <div className="mt-3 flex flex-col gap-2 lg:flex-row lg:items-center">
                      <SearchField skuAware value={entryQuery} onChange={setEntryQuery} label="Αναζήτηση στις καταμετρήσεις της συνεδρίας" placeholder="Αναζήτηση SKU, μεγέθους ή αποθήκης…" className="lg:flex-1" />
                      <SegmentedControl<EntryFilter>
                        value={entryFilter}
                        onChange={setEntryFilter}
                        label="Φίλτρο κατάστασης καταμετρήσεων"
                        options={[
                          { value: 'all', label: 'Όλες' },
                          { value: 'pending', label: 'Σε αναμονή' },
                          { value: 'posted', label: 'Καταχωρισμένες' },
                          { value: 'failed', label: 'Έλεγχος' },
                        ]}
                      />
                    </div>
                  </div>

                  {visibleEntries.length > 0 ? (
                    <div className="divide-y divide-slate-100">
                      {visibleEntries.map(({ identityKey, entry }) => {
                        const product = productBySku.get(entry.productSku.toLocaleUpperCase('el-GR'));
                        const warehouse = warehouseById.get(entry.warehouseId);
                        const quantity = Number(entry.quantityText);
                        const delta = entry.baselineOnHand == null
                          ? null
                          : quantity - entry.baselineOnHand;
                        const canEdit = entry.state !== 'posted' && entry.state !== 'submitting' && !submitting;
                        return (
                          <article key={identityKey} className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 px-4 py-3 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center sm:px-5">
                            <ProductThumb product={product} />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <SkuColorizedText
                                  sku={entry.productSku}
                                  suffix={entry.variantSuffix}
                                  gender={product?.gender}
                                  className="text-sm"
                                  masterClassName="text-slate-900"
                                />
                                <StatusPill tone={entryStateTone(entry.state)}>{entryStateLabel(entry.state)}</StatusPill>
                                {entry.quantityText === '0' && (
                                  <StatusPill>Ρητή μηδενική μέτρηση</StatusPill>
                                )}
                              </div>
                              <p className="mt-0.5 text-sm text-slate-500">
                                {entry.sizeInfo ? `Μέγεθος ${entry.sizeInfo}` : 'Χωρίς διάκριση μεγέθους'}
                                {' · '}
                                <span className="font-medium text-slate-700">{warehouse?.name || 'Μη κατονομασμένη αποθήκη'}</span>
                              </p>
                              {entry.state === 'failed' && entry.errorMessage && (
                                <p className="mt-1 text-sm font-medium text-red-700">{entry.errorMessage}</p>
                              )}
                            </div>
                            <div className="col-span-2 flex items-center justify-between gap-3 sm:col-span-1 sm:justify-end">
                              <div className="sm:text-right">
                                {entry.baselineOnHand == null ? (
                                  <>
                                    <p className="text-lg font-semibold tabular-nums text-slate-900">{formatInventoryInteger(Number.isFinite(quantity) ? quantity : 0)}</p>
                                    <p className="text-xs text-slate-500">Χωρίς αρχικό υπόλοιπο</p>
                                  </>
                                ) : (
                                  <>
                                    <StockChange before={entry.baselineOnHand} after={Number.isFinite(quantity) ? quantity : 0} className="text-lg" />
                                    <p className="text-xs tabular-nums text-slate-500">Μεταβολή {(delta || 0) > 0 ? '+' : ''}{formatInventoryInteger(delta || 0)}</p>
                                  </>
                                )}
                              </div>
                              {canEdit && (
                                <div className="flex items-center gap-1">
                                  <Button variant="quiet" size="sm" onClick={() => editEntry(entry)} aria-label={`Επανακαταμέτρηση ${entry.productSku}${entry.variantSuffix}`} className="max-sm:h-11">Επεξεργασία</Button>
                                  <IconButton icon={Trash2} label={`Αφαίρεση ${entry.productSku}${entry.variantSuffix} από τη συνεδρία`} danger size="sm" onClick={() => removeEntry(identityKey, entry)} className="max-sm:h-11 max-sm:w-11" />
                                </div>
                              )}
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  ) : (
                    <EmptyState
                      icon={ClipboardList}
                      variant="plain"
                      title={session.entryOrder.length === 0 ? 'Δεν υπάρχουν ακόμη καταμετρήσεις' : 'Δεν βρέθηκαν καταμετρήσεις'}
                      hint={session.entryOrder.length === 0
                        ? 'Σαρώστε ή αναζητήστε ένα SKU για να ξεκινήσετε.'
                        : 'Αλλάξτε την αναζήτηση ή το φίλτρο κατάστασης.'}
                    />
                  )}

                  {matchingEntryViews.length > VISIBLE_ENTRY_LIMIT && (
                    <p className="border-t border-slate-100 px-4 py-3 text-center text-xs text-slate-500">
                      Εμφανίζονται οι {formatInventoryInteger(VISIBLE_ENTRY_LIMIT)} πιο πρόσφατες από {formatInventoryInteger(matchingEntryViews.length)} καταμετρήσεις. Χρησιμοποιήστε την αναζήτηση για συγκεκριμένο SKU.
                    </p>
                  )}
                </section>
              </div>

              <footer className="shrink-0 border-t border-slate-200 bg-slate-50 px-4 py-3 sm:px-5">
                {submitting && (
                  <div className="mb-3 flex items-center gap-2 text-sm font-medium text-sky-800" role="status" aria-live="polite">
                    <Spinner size={15} aria-hidden="true" />
                    {submissionLabel || 'Επεξεργασία Συνεδρίας Απογραφής…'}
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2 lg:flex lg:flex-wrap lg:items-center">
                  <Button icon={Pause} onClick={onClose} disabled={submitting} aria-label="Παύση και κλείσιμο της Συνεδρίας Απογραφής">Παύση</Button>
                  {!statusCompleted && (
                    <Button
                      variant="danger-quiet"
                      icon={XCircle}
                      onClick={() => { setAbandonTarget({ id: session.sessionId, name: session.title }); setAbandonReason(''); }}
                      disabled={submitting}
                    >
                      Εγκατάλειψη
                    </Button>
                  )}
                  {!statusCompleted && (
                    <Button onClick={submitNextBatch} disabled={submitting || firstPendingBatchSize === 0} className="max-lg:px-2 lg:ml-auto">
                      {submissionKind === 'next' ? <Spinner size={16} /> : <Send size={16} aria-hidden="true" />}
                      Επόμενη παρτίδα{firstPendingBatchSize > 0 ? ` (${formatInventoryInteger(firstPendingBatchSize)})` : ''}
                    </Button>
                  )}
                  {!statusCompleted && (
                    <Button onClick={submitAllBatches} disabled={submitting || (progress?.pending || 0) === 0} className="max-lg:px-2">
                      {submissionKind === 'all' ? <Spinner size={16} /> : <PackageCheck size={16} aria-hidden="true" />}
                      Υποβολή όλων ({formatInventoryInteger(progress?.pending || 0)})
                    </Button>
                  )}
                  <Button variant="primary" onClick={completeSession} disabled={submitting} className={statusCompleted ? 'lg:ml-auto' : 'max-lg:col-span-2'}>
                    {submissionKind === 'complete' ? <Spinner size={16} /> : <CheckCircle2 size={16} aria-hidden="true" />}
                    Ολοκλήρωση
                  </Button>
                </div>
                <div className="mt-2.5 flex items-start gap-2 text-xs text-slate-500">
                  <Clock3 size={14} className="mt-px shrink-0" aria-hidden="true" />
                  <p>
                    Η «Παύση» διατηρεί το πρόχειρο σε αυτή τη συσκευή. Κάθε παρτίδα (έως {formatInventoryInteger(BATCH_SIZE)} γραμμές) είναι ατομική και επαναλήψιμη με το ίδιο αναγνωριστικό, ώστε μια διακοπή σύνδεσης να μην δημιουργεί διπλή καταχώριση.
                  </p>
                </div>
              </footer>
            </>
          )}
        </section>
      </div>

      {entryOpen && session?.status === 'open' && (
        <InventoryPostingDialog
          products={products}
          warehouses={warehouses.filter((warehouse) => warehouse.id === session.activeWarehouseId)}
          availability={availability}
          profileId={profileId}
          initialSelection={entrySelection}
          onRequestScan={requestScan}
          countSession={{
            reason: session.reason,
            onCollect: collectLines,
          }}
          onPrepareNext={() => setEntrySelection(null)}
          onClose={() => {
            setEntryOpen(false);
            setEntrySelection(null);
          }}
        />
      )}

      {abandonTarget && (
        <div
          className={`fixed inset-0 z-520 flex items-center justify-center ${OVERLAY} p-4`}
          role="presentation"
          onMouseDown={() => { if (!abandoning) setAbandonTarget(null); }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="abandon-count-session-title"
            className={`${DIALOG} w-full max-w-lg`}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <DialogHeader titleId="abandon-count-session-title" title="Εγκατάλειψη Συνεδρίας Απογραφής" description={abandonTarget.name} onClose={() => setAbandonTarget(null)} closeDisabled={abandoning} />
            <div className="space-y-4 overflow-y-auto p-5">
              <div className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-950">
                <AlertTriangle size={19} className="mt-0.5 shrink-0" aria-hidden="true" />
                <p>Οι ήδη καταχωρισμένες παρτίδες παραμένουν στο απόθεμα και στο Ιστορικό Κινήσεων. Οι μη υποβληθείσες γραμμές του προχείρου δεν εφαρμόζονται. Η αποθήκη απελευθερώνεται για νέα συνεδρία.</p>
              </div>
              <Field label="Αιτιολογία εγκατάλειψης">
                <textarea
                  autoFocus
                  value={abandonReason}
                  onChange={(event) => setAbandonReason(event.target.value)}
                  rows={3}
                  maxLength={500}
                  placeholder="π.χ. Η απογραφή θα επαναληφθεί με νέα οργάνωση"
                  className={`resize-none ${STOCK_INPUT}`}
                />
              </Field>
            </div>
            <DialogFooter>
              <Button onClick={() => setAbandonTarget(null)} disabled={abandoning}>Διατήρηση</Button>
              <Button variant="danger" onClick={confirmAbandon} disabled={abandoning || !abandonReason.trim()} className="max-sm:flex-1">
                {abandoning ? <Spinner size={16} /> : <XCircle size={16} aria-hidden="true" />}
                Εγκατάλειψη συνεδρίας
              </Button>
            </DialogFooter>
          </section>
        </div>
      )}
    </>
  );
}
