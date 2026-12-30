import { useCallback, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useUI } from '../components/UIProvider';
import { requestAppRestart } from '../lib/appUpdates';
import { offlineDb } from '../lib/offlineDb';
import { api, clearConfiguration } from '../lib/supabase';
import { formatNumber } from '../utils/numberFormat';

/** The state of this device's own copy of the data, and the ways to put it right. Every destructive act asks first. */
export function useDeviceMaintenance() {
    const queryClient = useQueryClient();
    const { showToast, confirm } = useUI();
    const [isOnline, setIsOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine);
    const [pendingSyncCount, setPendingSyncCount] = useState<number | null>(null);
    const [busy, setBusy] = useState(false);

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

    const forceSync = async () => {
        setBusy(true);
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
            setBusy(false);
            void refreshPendingSyncCount();
        }
    };

    const clearSyncQueue = async () => {
        const yes = await confirm({
            title: 'Διαγραφή αλλαγών που κόλλησαν',
            message: 'Θα χαθούν ΟΛΕΣ οι αλλαγές που δεν έχουν ανέβει ακόμη. Κάντε το μόνο αν έχουν κολλήσει και δεν ανεβαίνουν.',
            isDestructive: true,
            confirmText: 'Διαγραφή'
        });
        if (yes) {
            setBusy(true);
            try {
                await offlineDb.clearSyncQueue();
                await refreshPendingSyncCount();
                showToast("Οι αλλαγές που κόλλησαν διαγράφηκαν.", "success");
                requestAppRestart('Οι αλλαγές αποθηκεύτηκαν. Επανεκκινήστε όταν είστε έτοιμοι.');
            } catch (err) {
                showToast("Δεν έγινε. Δοκιμάστε ξανά.", "error");
            } finally {
                setBusy(false);
            }
        }
    };

    const wipeCache = async () => {
        const yes = await confirm({
            title: 'Διαγραφή μνήμης της συσκευής',
            message: 'Θα σβηστούν ΟΛΑ όσα έχει αποθηκεύσει αυτή η συσκευή, μαζί με αλλαγές που δεν ανέβηκαν ακόμη. Χρειάζεται σύνδεση στο ίντερνετ για να φορτώσουν ξανά. Θέλετε να συνεχίσουμε;',
            isDestructive: true,
            confirmText: 'Διαγραφή'
        });
        if (yes) {
            setBusy(true);
            try {
                await offlineDb.clearAll();
                showToast("Η μνήμη της συσκευής καθαρίστηκε.", "success");
                requestAppRestart('Οι αλλαγές αποθηκεύτηκαν. Επανεκκινήστε όταν είστε έτοιμοι.');
            } catch (err) {
                showToast("Δεν έγινε. Δοκιμάστε ξανά.", "error");
            } finally {
                setBusy(false);
            }
        }
    };

    const resetConnection = async () => {
        const yes = await confirm({
            title: 'Αλλαγή σύνδεσης βάσης',
            message: 'Θα διαγραφούν από αυτή τη συσκευή τα στοιχεία σύνδεσης (βάση, κλειδί εικόνων, κλειδί Gemini) και μετά την επανεκκίνηση θα εμφανιστεί η οθόνη αρχικής ρύθμισης. Τα δεδομένα στη βάση δεν επηρεάζονται.',
            isDestructive: true,
            confirmText: 'Αλλαγή σύνδεσης'
        });
        if (yes) clearConfiguration();
    };

    return { isOnline, pendingSyncCount, busy, setBusy, forceSync, clearSyncQueue, wipeCache, resetConnection };
}
