import { LABEL_PRINT_STORAGE_KEYS, priceVisibilityKey, readLabelPrintSettings, type LabelPrintSettings } from '../features/printing';
import { getLocalImageStoragePreference, setLocalImageStoragePreference } from '../lib/supabase';

/** Preferences that live on this device only (not in global_settings). */
export type DevicePrefs = { localImages: boolean; labels: LabelPrintSettings };

export const readDevicePrefs = (): DevicePrefs => ({ localImages: getLocalImageStoragePreference(), labels: readLabelPrintSettings() });

export const writeDevicePrefs = (prefs: DevicePrefs) => {
    setLocalImageStoragePreference(prefs.localImages);
    localStorage.setItem(LABEL_PRINT_STORAGE_KEYS.format, prefs.labels.format);
    localStorage.setItem(priceVisibilityKey(prefs.labels.format), String(prefs.labels.showPrice));
    localStorage.setItem(LABEL_PRINT_STORAGE_KEYS.priceTier, prefs.labels.priceTier);
    localStorage.setItem(LABEL_PRINT_STORAGE_KEYS.codifiedPrice, String(prefs.labels.codifiedPrice));
};
