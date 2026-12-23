import Spinner from './ui/Spinner';
import { useRestartDraft } from '../hooks/useRestartBlocker';
import { requestAppRestart } from '../lib/appUpdates';

import React, { useState, useRef } from 'react';
import { ShieldCheck, Server, ArrowRight, HardDrive, Upload } from 'lucide-react';
import { saveConfiguration, api } from '../lib/supabase';
import BrandMark from './ui/BrandMark';
import { useUI } from './UIProvider';
import { useIsMobile } from '../hooks/useIsMobile';
import { validateBackup, getDefaultRestoreOptions } from '../lib/backupConfig';
import MobileSetupScreen from './mobile/MobileSetupScreen';
import { Button, Field, INPUT } from './ui/kit';
import { isEncryptedBackupPackage, readBackupBytes } from '../lib/backupPackage';

export default function SetupScreen() {
    const isMobile = useIsMobile();
    const [url, setUrl] = useState('');
    const [key, setKey] = useState('');
    const [geminiKey, setGeminiKey] = useState('');
    const [isRestoring, setIsRestoring] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const { showToast, confirm } = useUI();

    const setupRestart = useRestartDraft('Ρύθμιση σύνδεσης', { url, key, geminiKey }, { busy: isRestoring });

    if (isMobile) {
        return <MobileSetupScreen />;
    }

    const handleSave = (e: React.FormEvent) => {
        e.preventDefault();
        if (url && key) {
            saveConfiguration(url, key, geminiKey);
            setupRestart.markSaved();
        }
    };

    const handleRunLocally = () => {
        localStorage.setItem('ILIOS_LOCAL_MODE', 'true');
        setupRestart.markSaved();
        requestAppRestart('Οι αλλαγές θα εφαρμοστούν μετά την επανεκκίνηση.');
    };

    const handleRestoreBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        try {
                const bytes = new Uint8Array(await file.arrayBuffer());
                let password: string | undefined;
                if (isEncryptedBackupPackage(bytes)) {
                    password = window.prompt('Εισαγάγετε τον κωδικό του backup:') ?? undefined;
                    if (!password) return;
                }
                const backupData = await readBackupBytes(bytes, password);
                const validation = validateBackup(backupData);

                if (!validation.valid) {
                    showToast(validation.errors.join(' '), 'error');
                    return;
                }

                const confirmed = await confirm({
                    title: 'Εισαγωγή Backup',
                    message: `${validation.summary}\n\nΤο ERP θα ξεκινήσει σε τοπική λειτουργία με τα δεδομένα του backup. Συνέχεια;`,
                    isDestructive: false,
                    confirmText: 'Εισαγωγή',
                });
                if (!confirmed) return;

                setIsRestoring(true);
                showToast('Φόρτωση τοπικών δεδομένων...', 'info');

                await api.restoreSystem(backupData, {
                    ...getDefaultRestoreOptions(validation.availableTables),
                    mode: 'exact',
                    restoreConfig: validation.hasConfig,
                    includeSyncQueue: validation.hasSyncQueue,
                    includeImages: validation.imageCount > 0,
                    includeLocalExtras: validation.hasExtras || true,
                });

                showToast('Επιτυχής επαναφορά! Το ERP θα ξεκινήσει τοπικά.', 'success');
                setupRestart.markSaved();
                requestAppRestart('Οι αλλαγές αποθηκεύτηκαν. Επανεκκινήστε όταν είστε έτοιμοι.');
            } catch {
                showToast('Το αρχείο δεν είναι έγκυρο αντίγραφο Ilios ERP.', 'error');
            } finally {
                setIsRestoring(false);
                if (fileInputRef.current) fileInputRef.current.value = '';
            }
    };

    return (
        <main className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 py-10">
            <div className="mb-8 flex flex-col items-center text-center">
                <BrandMark size={80} />
                <h1 className="mt-4 font-display text-3xl font-bold text-slate-900">Εκκίνηση Ilios ERP</h1>
                <p className="mt-1 text-sm text-slate-500">Επιλέξτε τρόπο λειτουργίας για τη βάση δεδομένων σας.</p>
            </div>

            <div className="w-full max-w-lg divide-y divide-slate-200 rounded-3xl border border-slate-200 bg-white">
                {/* Option 1: Supabase */}
                <section aria-labelledby="setup-cloud" className="p-6">
                    <h2 id="setup-cloud" className="mb-4 flex items-center gap-2 font-display text-lg font-bold text-slate-900">
                        <Server size={18} className="text-laurel-600" aria-hidden /> Σύνδεση Cloud (Supabase)
                    </h2>
                    <form onSubmit={handleSave} className="space-y-4">
                        <Field label="URL έργου Supabase">
                            <input type="text" required value={url} onChange={e => setUrl(e.target.value)} placeholder="https://….supabase.co" autoComplete="off" spellCheck={false} className={`${INPUT} h-11 font-mono`} />
                        </Field>
                        <Field label="Ανώνυμο κλειδί Supabase">
                            <input type="password" required value={key} onChange={e => setKey(e.target.value)} autoComplete="off" className={`${INPUT} h-11 font-mono`} />
                        </Field>
                        <Button type="submit" variant="primary" size="lg" className="w-full">
                            Σύνδεση & Έναρξη <ArrowRight size={18} aria-hidden />
                        </Button>
                    </form>
                </section>

                {/* Option 2: Local Standalone */}
                <section aria-labelledby="setup-local" className="p-6">
                    <h2 id="setup-local" className="flex items-center gap-2 font-display text-lg font-bold text-slate-900">
                        <HardDrive size={18} className="text-laurel-600" aria-hidden /> Τοπική Λειτουργία (Standalone)
                    </h2>
                    <p className="mt-1 text-sm leading-relaxed text-slate-600">
                        Λειτουργία χωρίς cloud. Τα δεδομένα αποθηκεύονται <strong className="font-semibold text-amber-800">μόνο</strong> στον browser σας. Ιδανικό για πλήρη ιδιωτικότητα ή δοκιμές.
                    </p>
                    <input type="file" accept=".json,.iliosbackup" className="hidden" ref={fileInputRef} onChange={handleRestoreBackup} />
                    <div className="mt-4 flex flex-wrap gap-2">
                        <Button onClick={() => fileInputRef.current?.click()} className="flex-1">
                            {isRestoring ? <Spinner size={16} /> : <Upload size={16} />}
                            Φόρτωση από backup
                        </Button>
                        <Button variant="quiet" onClick={handleRunLocally} className="flex-1">Συνέχεια με κενή βάση</Button>
                    </div>
                </section>
            </div>

            <p className="mt-6 flex items-center gap-2 text-xs text-slate-500">
                <ShieldCheck size={14} aria-hidden /> Προστασία δεδομένων · Ilios ERP v1.0
            </p>
        </main>
    );
}
