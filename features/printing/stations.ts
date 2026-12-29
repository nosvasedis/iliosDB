import { supabase, isLocalMode } from '../../lib/supabase';
import { appUpdates } from '../../lib/appUpdates';
import { routeLabels, thermalLabel, type ThermalModel } from './thermal';
import type { PrintLabelItem } from './printTypes';
import type { GlobalSettings } from '../../types';

export type StationStatus = {
    profiles: Record<ThermalModel, { enabled: boolean; online: boolean }>;
    stations: { fingerprint: string; title: string; seen: string; devices: ThermalModel[] }[] | null;
    jobs: { id: string; state: string; created: string; model: ThermalModel; copies: number }[] | null;
};

export async function labelsRpc<T = StationStatus>(action: string, args = {}): Promise<T> {
    const { data, error } = await supabase.rpc('ilios_labels', { action, args });
    if (error) throw Error(error.message);
    return data as T;
}

export async function dispatchLabels(items: PrintLabelItem[], settings: GlobalSettings, notify: (message: string) => void) {
    const model = routeLabels(items);
    if (!model || isLocalMode) return false;
    const profile = await labelsRpc('status').then(s => s.profiles?.[model]).catch(() => undefined);
    if (!profile?.enabled) return false;
    if (!profile.online) {
        if (window.confirm('Ο εκτυπωτής USB είναι εκτός σύνδεσης. Άνοιγμα της εκτύπωσης του browser;')) return false;
        return true;
    }
    const total = items.reduce((sum, item) => sum + item.quantity, 0);
    if (total > 500) throw Error('Επιτρέπονται έως 500 καρτελάκια ανά αποστολή.');
    // The browser generates the dots. An already open tab can still have an older layout.
    if (model === 'tsc' && total > 1) {
        await appUpdates.check(true);
        if (appUpdates.getSnapshot().availableBuildId &&
            !window.confirm('Υπάρχει νεότερη έκδοση του iliosDB. Για την πιο πρόσφατη διάταξη πάτησε Ακύρωση και ενημέρωσε την εφαρμογή. Να εκτυπωθούν ' + total + ' καρτελάκια με την τρέχουσα έκδοση;')) {
            return true;
        }
    }
    const pages = items.map(item => {
        const { bits, count } = thermalLabel(item, settings);
        return { bits, count };
    });
    const id = crypto.randomUUID();
    notify('Αποστολή στην ουρά εκτύπωσης…');
    // A lost response can mean a successful submit. Never automatically retry or print locally.
    try {
        await labelsRpc('submit', { model, id, pages });
        for (let i = 0; i < 15; i++) {
            await new Promise(resolve => setTimeout(resolve, 1500));
            const state = await labelsRpc<string>('receipt', { id });
            if (state === 'spooled') {
                notify('Η ουρά των Windows παρέλαβε ' + total + ' καρτελάκια.');
                return true;
            }
            if (state === 'error' || state === 'expired') break;
        }
    } catch { /* A response may be lost after the printer has already started. */ }
    throw Error('Δεν επιβεβαιώθηκε η εκτύπωση. Έλεγξε την ουρά στις Ρυθμίσεις και τον εκτυπωτή πριν ξαναστείλεις.');
}
