import Spinner from '../ui/Spinner';
import React from 'react';
import { CheckCircle2, Save } from 'lucide-react';
import { DetailsButton } from './detailsUi';

export default function DetailsFooter({
    isSaving,
    isDirty,
    onSave,
    onClose,
}: {
    isSaving: boolean;
    isDirty: boolean;
    onSave: () => void;
    onClose: () => void;
}) {
    return (
        <footer className={`flex shrink-0 flex-wrap items-center justify-between gap-3 border-t px-5 py-3 transition-colors md:px-6 ${isDirty ? 'border-amber-300 bg-amber-50' : 'border-slate-200 bg-slate-50'}`}>
            <div className="flex min-h-8 items-center gap-4 text-sm" aria-live="polite">
                {isDirty ? (
                    <span className="flex items-center gap-2 font-semibold text-amber-800">
                        <span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden />
                        Μη αποθηκευμένες αλλαγές
                    </span>
                ) : (
                    <span className="flex items-center gap-1.5 text-slate-500">
                        <CheckCircle2 size={15} className="text-emerald-600" aria-hidden /> Όλα αποθηκευμένα
                    </span>
                )}
                <span className="hidden items-center gap-1 text-xs text-slate-500 md:flex">
                    <kbd className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 font-sans text-[11px] font-medium">Ctrl</kbd>
                    <kbd className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 font-sans text-[11px] font-medium">S</kbd>
                    <span className="ml-0.5">για αποθήκευση</span>
                </span>
            </div>
            <div className="flex items-center gap-2">
                <DetailsButton variant="ghost" size="lg" onClick={onClose}>
                    Κλείσιμο
                </DetailsButton>
                <DetailsButton
                    variant={isDirty || isSaving ? 'primary' : 'secondary'}
                    size="lg"
                    icon={isSaving ? Spinner : Save}
                    onClick={onSave}
                    disabled={isSaving}
                    className={`min-w-38`}
                >
                    {isSaving ? 'Αποθήκευση…' : 'Αποθήκευση'}
                </DetailsButton>
            </div>
        </footer>
    );
}
