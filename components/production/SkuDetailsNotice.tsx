import Spinner from '../ui/Spinner';
import React from 'react';
import { } from 'lucide-react';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import { Button, OVERLAY } from '../ui/kit';

/** Shown while the SKU window loads, or when it could not (then with `onRetry`). */
export default function SkuDetailsNotice({ onClose, onRetry }: { onClose: () => void; onRetry?: () => void }) {
    useEscapeToClose(onClose);
    return (
        <div className={`fixed inset-0 z-650 flex items-center justify-center p-4 ${OVERLAY}`}>
            <div className="rounded-3xl bg-white p-6 text-center shadow-2xl" role="status">
                {onRetry ? null : <Spinner size={24} className="mx-auto mb-3 text-slate-500" aria-hidden />}
                <p className="text-sm font-medium text-slate-700">{onRetry ? 'Δεν ήταν δυνατή η φόρτωση των στοιχείων SKU.' : 'Φόρτωση στοιχείων SKU…'}</p>
                <div className="mt-4 flex justify-center gap-2">
                    <Button variant="quiet" size="sm" onClick={onClose}>Κλείσιμο</Button>
                    {onRetry ? <Button variant="primary" size="sm" onClick={onRetry}>Επανάληψη</Button> : null}
                </div>
            </div>
        </div>
    );
}
