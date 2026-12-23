import Spinner from '../ui/Spinner';
import { useRestartDraft } from '../../hooks/useRestartBlocker';
import { requestAppRestart } from '../../lib/appUpdates';

import React, { useState, useRef } from 'react';
import { ArrowRight, HardDrive, Server, ShieldCheck, Upload } from 'lucide-react';
import { saveConfiguration, api } from '../../lib/supabase';
import BrandMark from '../ui/BrandMark';
import { validateBackup, getDefaultRestoreOptions } from '../../lib/backupConfig';
import { useUI } from '../UIProvider';
import { Button, Field, INPUT, SegmentedControl } from '../ui/kit';
import { isEncryptedBackupPackage, readBackupBytes } from '../../lib/backupPackage';

export default function MobileSetupScreen() {
    const [url, setUrl] = useState('');
    const [key, setKey] = useState('');
    const [isRestoring, setIsRestoring] = useState(false);
    const [mode, setMode] = useState<'cloud' | 'local'>('cloud');
    const fileInputRef = useRef<HTMLInputElement>(null);
    const { showToast } = useUI();

    const setupRestart = useRestartDraft('Ρύθμιση σύνδεσης', { url, key }, { busy: isRestoring });

    const handleSave = (e: React.FormEvent) => {
        e.preventDefault();
        if(url && key) {
            saveConfiguration(url, key, '');
            setupRestart.markSaved();
        }
    };

    const handleRestoreBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        try {
                const bytes = new Uint8Array(await file.arrayBuffer());
                let password: string | undefined;
                if (isEncryptedBackupPackage(bytes)) {
                    password = window.prompt('Κωδικός κρυπτογραφημένου backup:') ?? undefined;
                    if (!password) return;
                }
                const backupData = await readBackupBytes(bytes, password);
                const validation = validateBackup(backupData);
                if (!validation.valid) {
                    showToast(validation.errors.join(' '), 'error');
                    return;
                }

                setIsRestoring(true);
                showToast('Φόρτωση...', 'info');
                await api.restoreSystem(backupData, {
                    ...getDefaultRestoreOptions(validation.availableTables),
                    mode: 'exact',
                    restoreConfig: validation.hasConfig,
                    includeSyncQueue: validation.hasSyncQueue,
                    includeImages: validation.imageCount > 0,
                    includeLocalExtras: validation.hasExtras || true,
                });
                showToast('Επιτυχία!', 'success');
                setupRestart.markSaved();
                requestAppRestart('Οι αλλαγές αποθηκεύτηκαν. Επανεκκινήστε όταν είστε έτοιμοι.');
            } catch {
                showToast('Μη έγκυρο αρχείο.', 'error');
            } finally {
                setIsRestoring(false);
                if (fileInputRef.current) fileInputRef.current.value = '';
            }
    };

    return (
        <main className="flex min-h-dvh flex-col bg-slate-50 px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(1.5rem,env(safe-area-inset-top))]">
            <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-6">
                <div className="mb-6 flex flex-col items-center text-center">
                    <BrandMark size={76} />
                    <h1 className="mt-3 font-display text-2xl font-bold text-slate-900">Εκκίνηση Ilios ERP</h1>
                    <p className="mt-1 text-sm text-slate-500">Επιλέξτε τρόπο λειτουργίας για τη βάση δεδομένων σας.</p>
                </div>

                <div className="rounded-3xl border border-slate-200 bg-white p-5">
                    <SegmentedControl<'cloud' | 'local'>
                        label="Τρόπος λειτουργίας"
                        className="mb-5 flex w-full [&>button]:h-10! [&>button]:flex-1"
                        value={mode}
                        options={[{ value: 'cloud', label: 'Σύνδεση cloud', icon: Server }, { value: 'local', label: 'Τοπική βάση', icon: HardDrive }]}
                        onChange={setMode}
                    />

                    {mode === 'cloud' ? (
                        <form onSubmit={handleSave} className="space-y-4">
                            <Field label="URL έργου Supabase">
                                <input type="text" inputMode="url" required value={url} onChange={e => setUrl(e.target.value)} placeholder="https://….supabase.co" autoComplete="off" autoCapitalize="none" spellCheck={false} className={`${INPUT} h-12 font-mono text-base!`} />
                            </Field>
                            <Field label="Ανώνυμο κλειδί Supabase">
                                <input type="password" required value={key} onChange={e => setKey(e.target.value)} autoComplete="off" className={`${INPUT} h-12 font-mono text-base!`} />
                            </Field>
                            <Button type="submit" variant="primary" size="lg" className="w-full">
                                Σύνδεση <ArrowRight size={18} aria-hidden />
                            </Button>
                        </form>
                    ) : (
                        <div>
                            <p className="text-sm leading-relaxed text-slate-600">
                                Λειτουργία χωρίς ίντερνετ. Τα δεδομένα αποθηκεύονται <strong className="font-semibold text-amber-800">μόνο</strong> στη συσκευή.
                            </p>
                            <input type="file" accept=".json,.iliosbackup" className="hidden" ref={fileInputRef} onChange={handleRestoreBackup}/>
                            <Button size="lg" className="mt-5 w-full" disabled={isRestoring} onClick={() => fileInputRef.current?.click()}>
                                {isRestoring ? <Spinner size={18} aria-hidden /> : <Upload size={18} aria-hidden />}
                                Φόρτωση από backup
                            </Button>
                            <Button
                                variant="quiet"
                                size="lg"
                                className="mt-2 w-full"
                                disabled={isRestoring}
                                onClick={() => { localStorage.setItem('ILIOS_LOCAL_MODE', 'true'); setupRestart.markSaved(); requestAppRestart('Οι αλλαγές θα εφαρμοστούν μετά την επανεκκίνηση.'); }}
                            >
                                Συνέχεια με κενή βάση
                            </Button>
                        </div>
                    )}
                </div>
            </div>

            <p className="flex items-center justify-center gap-2 text-xs text-slate-500">
                <ShieldCheck size={14} aria-hidden /> Προστασία δεδομένων
            </p>
        </main>
    );
}
