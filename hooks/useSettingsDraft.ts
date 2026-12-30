import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useUI } from '../components/UIProvider';
import { isPositive } from '../components/settings/settingsUi';
import type { LabelPrintSettings } from '../features/printing';
import { requestAppRestart } from '../lib/appUpdates';
import { api, GEMINI_API_KEY } from '../lib/supabase';
import type { GlobalSettings } from '../types';
import { readDevicePrefs, writeDevicePrefs, type DevicePrefs } from '../utils/devicePrefs';
import { DEFAULT_PRICING_RULES, validatePricingRules } from '../utils/pricingRules';
import { useSettings } from './api/useSettings';
import { useRestartDraft } from './useRestartBlocker';

/** The settings being edited, on every screen size: one set of checks and one way to save. */
export function useSettingsDraft({ busy = false }: { busy?: boolean } = {}) {
    const queryClient = useQueryClient();
    const { showToast } = useUI();
    const { data: saved } = useSettings();
    const [settings, setSettings] = useState<GlobalSettings | null>(null);
    const [geminiKey, setGeminiKey] = useState(GEMINI_API_KEY);
    const [savedGeminiKey, setSavedGeminiKey] = useState(GEMINI_API_KEY);
    const [devicePrefs, setDevicePrefs] = useState<DevicePrefs>(readDevicePrefs);
    const [isSaving, setIsSaving] = useState(false);
    const restart = useRestartDraft('Ρυθμίσεις', { settings, key: geminiKey, device: devicePrefs }, { enabled: !!settings, busy: isSaving || busy });

    useEffect(() => {
        if (saved && !restart.dirty) {
            restart.markSaved({ settings: saved, key: geminiKey, device: devicePrefs });
            setSettings(saved);
        }
    }, [saved]);

    const silverError = !settings || isPositive(settings.silver_price_gram) ? null : 'Η τιμή ασημιού πρέπει να είναι μεγαλύτερη του 0.';
    const labelsError = !settings || [settings.barcode_width_mm, settings.barcode_height_mm, settings.retail_barcode_width_mm, settings.retail_barcode_height_mm].every(isPositive)
        ? null
        : 'Οι διαστάσεις ετικετών πρέπει να είναι μεγαλύτερες του 0.';
    const pricingError = silverError || (settings ? validatePricingRules({ ...DEFAULT_PRICING_RULES, ...settings.pricing_rules }) : null);

    /** `onInvalid` opens the section that needs a correction. */
    const save = async (onInvalid: (section: 'pricing' | 'labels') => void) => {
        if (!settings || isSaving) return;
        const invalid = pricingError ? 'pricing' : labelsError ? 'labels' : null;
        if (invalid) {
            onInvalid(invalid);
            showToast((pricingError || labelsError)!, 'error');
            return;
        }
        setIsSaving(true);
        try {
            // Κεντρική αποθήκευση για τοπικά και απομακρυσμένα δεδομένα.
            await api.updateSettings(settings);
            writeDevicePrefs(devicePrefs);

            const keyChanged = geminiKey !== savedGeminiKey;
            if (keyChanged) {
                localStorage.setItem('VITE_GEMINI_API_KEY', geminiKey);
                setSavedGeminiKey(geminiKey);
            }
            restart.markSaved();
            await queryClient.invalidateQueries({ queryKey: ['settings'] });

            if (keyChanged) {
                requestAppRestart('Οι αλλαγές αποθηκεύτηκαν. Επανεκκινήστε όταν είστε έτοιμοι.');
                return;
            }
            showToast('Οι ρυθμίσεις αποθηκεύτηκαν.', 'success');
        } catch (err: any) {
            showToast(err?.message ? `Σφάλμα κατά την αποθήκευση: ${err.message}` : 'Σφάλμα κατά την αποθήκευση.', 'error');
        } finally {
            setIsSaving(false);
        }
    };

    const discard = () => {
        if (!settings) return;
        const restored = { settings: saved ?? settings, key: savedGeminiKey, device: readDevicePrefs() };
        setSettings(restored.settings);
        setGeminiKey(restored.key);
        setDevicePrefs(restored.device);
        restart.markSaved(restored);
    };

    return {
        saved, settings, setSettings,
        updateSettings: (patch: Partial<GlobalSettings>) => setSettings(prev => prev && { ...prev, ...patch }),
        geminiKey, setGeminiKey,
        devicePrefs, setDevicePrefs,
        updateLabelPrefs: (patch: Partial<LabelPrintSettings>) => setDevicePrefs(prev => ({ ...prev, labels: { ...prev.labels, ...patch } })),
        silverError, pricingError, labelsError,
        isDirty: restart.dirty, isSaving, save, discard,
    };
}
