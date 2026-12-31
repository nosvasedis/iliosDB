import React, { useMemo, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { readPriceVisibility, type LabelPrintSettings } from '../../features/printing/labelPrintSettings';
import { readRetailRoll } from '../../features/printing/retailRolls';
import { APP_BUILD_ID } from '../../lib/appUpdates';
import { getConnectionSummary } from '../../lib/supabase';
import type { GlobalSettings } from '../../types';
import { formatNumber } from '../../utils/numberFormat';
import { formatDecimal } from '../../utils/pricingEngine';
import RetailRollPicker from '../printing/RetailRollPicker';
import { IconButton } from '../ui/kit';
import { InfoRow, isPositive, NumberField, Segmented, SettingRow, SettingsSection, ToggleRow } from './settingsUi';

/** The price our costs are calculated with, next to the one the catalogue was last calculated with. */
export function SilverPriceField({ settings, error, onChange, onPhone = false }: {
    settings: GlobalSettings; error: string | null; onChange: (value: number) => void; onPhone?: boolean;
}) {
    const silverBase = settings.last_calc_silver_price;
    const silverDelta = isPositive(settings.silver_price_gram) && isPositive(silverBase)
        ? (settings.silver_price_gram - silverBase) / silverBase
        : null;
    return (
        <div className="space-y-4">
            <NumberField
                label="Επεξεργασία τιμής προγράμματος"
                unit="€/g"
                step="0.001"
                value={settings.silver_price_gram}
                invalid={!!error}
                onChange={onChange}
            />
            {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{error}</p>}
            <div className="text-xs leading-relaxed">
                <p className="text-slate-500">Βάση τελευταίου επανυπολογισμού</p>
                <p className="text-sm font-semibold tabular-nums text-slate-900">{formatDecimal(silverBase, 3)} €/g</p>
                {silverDelta !== null && (
                    <p className={`mt-1 ${Math.abs(silverDelta) < 0.0005 ? 'text-slate-500' : 'font-semibold text-amber-800'}`}>
                        {Math.abs(silverDelta) < 0.0005 ? 'Ίδια με τη βάση του καταλόγου.' : `${silverDelta > 0 ? '+' : ''}${formatDecimal(silverDelta * 100, 1)}% σε σχέση με τη βάση. Ενημερώστε τις τιμές από την «Τιμολόγηση»${onPhone ? ' σε υπολογιστή' : ''}.`}
                    </p>
                )}
            </div>
        </div>
    );
}

/** Width and height of a label, with its outline to scale so an edit is easy to sanity-check. */
export function LabelSize({ name, width, height, onWidth, onHeight }: {
    name: string; width: number; height: number; onWidth: (value: number) => void; onHeight: (value: number) => void;
}) {
    const valid = isPositive(width) && isPositive(height);
    const scale = valid ? Math.min(148 / width, 56 / height) : 0;
    return (
        <div className="flex flex-wrap items-center gap-4">
            <div className="flex h-16 w-40 items-center justify-center max-sm:h-auto max-sm:justify-start">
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
            <div className="grid w-60 grid-cols-2 gap-3 max-sm:w-full">
                <NumberField label="Πλάτος" name={`${name}, πλάτος`} unit="mm" step="0.5" value={width} invalid={!isPositive(width)} onChange={onWidth} />
                <NumberField label="Ύψος" name={`${name}, ύψος`} unit="mm" step="0.5" value={height} invalid={!isPositive(height)} onChange={onHeight} />
            </div>
        </div>
    );
}

/** Sizes for the browser's printing, and what a new print starts with on this device. */
export function LabelSettings({ settings, error, onChange, prefs, onPrefsChange }: {
    settings: GlobalSettings; error: string | null; onChange: (patch: Partial<GlobalSettings>) => void;
    prefs: LabelPrintSettings; onPrefsChange: (patch: Partial<LabelPrintSettings>) => void;
}) {
    return (
        <>
            <SettingsSection
                title="Ρολό λιανικής"
                description="Διάλεξε το ρολό που είναι τώρα στον TSC και πάτησε «Αποθήκευση». Ισχύει για όλες τις συσκευές. Μετά από αλλαγή ρολού πάτησε μία φορά το FEED του εκτυπωτή."
            >
                <RetailRollPicker value={readRetailRoll(settings.retail_label_roll)} onChange={retail_label_roll => onChange({ retail_label_roll })} />
            </SettingsSection>
            <SettingsSection title="Διαστάσεις ετικετών">
                <SettingRow
                    title="Ετικέτα χονδρικής"
                    description="Για κοσμήματα χονδρικής."
                    control={(
                        <LabelSize
                            name="Ετικέτα χονδρικής"
                            width={settings.barcode_width_mm}
                            height={settings.barcode_height_mm}
                            onWidth={value => onChange({ barcode_width_mm: value })}
                            onHeight={value => onChange({ barcode_height_mm: value })}
                        />
                    )}
                />
                <SettingRow
                    title="Ετικέτα λιανικής"
                    description="Αριστερά QR και ήλιος. Δεξιά ο κωδικός και από κάτω ILIOS KOSMIMA ή τιμή."
                    control={(
                        <LabelSize
                            name="Ετικέτα λιανικής"
                            width={settings.retail_barcode_width_mm}
                            height={settings.retail_barcode_height_mm}
                            onWidth={value => onChange({ retail_barcode_width_mm: value })}
                            onHeight={value => onChange({ retail_barcode_height_mm: value })}
                        />
                    )}
                />
            </SettingsSection>
            {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2.5 text-sm font-medium text-red-700">{error}</p>}

            <SettingsSection
                title="Προεπιλογές εκτύπωσης"
                description="Οι αρχικές επιλογές στην Εκτύπωση ετικετών και στο Μητρώο. Ισχύουν για αυτή τη συσκευή και αλλάζουν και από την ίδια την εκτύπωση."
            >
                <SettingRow
                    title="Τύπος ετικέτας"
                    control={(
                        <Segmented
                            label="Τύπος ετικέτας"
                            value={prefs.format}
                            options={[{ value: 'standard', label: 'Χονδρική' }, { value: 'retail', label: 'Λιανική' }]}
                            onChange={format => onPrefsChange({ format, showPrice: readPriceVisibility(format) })}
                        />
                    )}
                />
                <ToggleRow title="Εμφάνιση τιμής" description={prefs.format === 'retail' ? 'Η τιμή αντικαθιστά το ILIOS KOSMIMA. Αρχικά είναι κρυφή.' : 'Τυπώνει την τιμή πάνω στην ετικέτα.'} checked={prefs.showPrice} onChange={showPrice => onPrefsChange({ showPrice })} />
                <SettingRow
                    title="Τιμή που τυπώνεται"
                    disabled={!prefs.showPrice}
                    control={(
                        <Segmented
                            label="Τιμή που τυπώνεται"
                            value={prefs.priceTier}
                            disabled={!prefs.showPrice}
                            options={[{ value: 'wholesale', label: 'Χονδρικής' }, { value: 'retail', label: 'Λιανικής' }]}
                            onChange={priceTier => onPrefsChange({ priceTier })}
                        />
                    )}
                />
                <ToggleRow title="Κωδικοποιημένη τιμή" description="Τυπώνει κωδικό αντί για ποσό, π.χ. 32,20 € → 132209." checked={prefs.codifiedPrice} disabled={!prefs.showPrice} onChange={codifiedPrice => onPrefsChange({ codifiedPrice })} />
            </SettingsSection>
        </>
    );
}

export function ConnectionInfo({ isOnline, pendingSyncCount, children }: { isOnline: boolean; pendingSyncCount: number | null; children?: React.ReactNode }) {
    const connection = useMemo(() => getConnectionSummary(), []);
    return (
        <SettingsSection title="Σύνδεση">
            <InfoRow label="Λειτουργία" value={connection.localMode ? 'Τοπική (χωρίς cloud)' : 'Cloud'} />
            {!connection.localMode && <InfoRow label="Βάση δεδομένων" value={connection.databaseHost || '—'} ok={!!connection.databaseHost} />}
            <InfoRow label="Κατάσταση δικτύου" value={isOnline ? 'Σε σύνδεση' : 'Εκτός σύνδεσης'} ok={isOnline} />
            <InfoRow label="Εκκρεμείς αλλαγές" value={pendingSyncCount === null ? '—' : formatNumber(pendingSyncCount)} ok={pendingSyncCount === null ? undefined : pendingSyncCount === 0} />
            <InfoRow label="Έκδοση εφαρμογής" value={<span className="font-mono">{APP_BUILD_ID}</span>} />
            {children}
        </SettingsSection>
    );
}

export function DevicePreferences({ localImages, onLocalImagesChange, geminiKey, onGeminiKeyChange, geminiKeyFromEnv }: {
    localImages: boolean; onLocalImagesChange: (value: boolean) => void;
    geminiKey: string; onGeminiKeyChange: (value: string) => void; geminiKeyFromEnv: boolean;
}) {
    const [showGeminiKey, setShowGeminiKey] = useState(false);
    return (
        <SettingsSection title="Σε αυτή τη συσκευή">
            <ToggleRow
                title="Τοπική αποθήκευση νέων εικόνων"
                description="Οι νέες φωτογραφίες προϊόντων αποθηκεύονται στη βάση (WebP) αντί για το cloud, μειώνοντας τις κλήσεις στο διαδίκτυο. Χωρίς σύνδεση αυτό γίνεται πάντα."
                checked={localImages}
                onChange={onLocalImagesChange}
            />
            <SettingRow
                title="Κλειδί Gemini API"
                description={geminiKeyFromEnv
                    ? 'Για τις λειτουργίες AI (περιγραφές, ανάλυση εικόνων). Το κλειδί ορίζεται από τη διαμόρφωση της εγκατάστασης και δεν αλλάζει από εδώ.'
                    : 'Για τις λειτουργίες AI (περιγραφές, ανάλυση εικόνων). Αποθηκεύεται μόνο σε αυτή τη συσκευή. Η αλλαγή ισχύει μετά από επανεκκίνηση.'}
                control={geminiKeyFromEnv ? (
                    <span className="text-sm font-medium text-slate-500">Από την εγκατάσταση</span>
                ) : (
                    <span className="flex h-10 w-80 max-w-full items-center gap-1 rounded-xl border border-slate-200 bg-white pl-3 pr-1 transition-colors max-md:h-11 max-sm:w-full focus-within:border-laurel-500 focus-within:ring-3 focus-within:ring-laurel-500/15 hover:border-slate-300">
                        <input
                            type={showGeminiKey ? 'text' : 'password'}
                            value={geminiKey}
                            onChange={(e) => onGeminiKeyChange(e.target.value)}
                            placeholder="AIzaSy..."
                            autoComplete="off"
                            spellCheck={false}
                            aria-label="Κλειδί Gemini API"
                            className="h-full w-full min-w-0 bg-transparent font-mono text-sm text-slate-900 outline-hidden max-md:text-base placeholder:text-slate-400"
                        />
                        <IconButton icon={showGeminiKey ? EyeOff : Eye} label={showGeminiKey ? 'Απόκρυψη κλειδιού' : 'Εμφάνιση κλειδιού'} size="sm" onClick={() => setShowGeminiKey(v => !v)} />
                    </span>
                )}
            />
        </SettingsSection>
    );
}
