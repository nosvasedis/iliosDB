import { useRestartDraft } from '../../hooks/useRestartBlocker';
import { formatNumber } from '../../utils/numberFormat';
import React, { useState } from 'react';
import { Tag } from 'lucide-react';
import { Button, Field, INPUT } from '../ui/kit';
import { OrderWindow } from './OrderWindow';

export function OrderBulkTagModal({
    count,
    isProcessing,
    onClose,
    onSave,
}: {
    count: number;
    isProcessing: boolean;
    onClose: () => void;
    onSave: (tag: string) => void;
}) {
    const [tag, setTag] = useState('');
    useRestartDraft('Ετικέτες παραγγελιών', tag);

    const trimmed = tag.trim();

    return (
        <OrderWindow
            title="Μαζική ετικέτα"
            description={<>Θα προστεθεί σε <strong className="font-semibold text-slate-700">{formatNumber(count)} επιλεγμένες παραγγελίες</strong>.</>}
            icon={Tag}
            onClose={onClose}
            closeDisabled={isProcessing}
            layer="z-350"
            width="max-w-md"
            footer={(
                <>
                    <Button variant="quiet" onClick={onClose} disabled={isProcessing}>Ακύρωση</Button>
                    <Button variant="primary" onClick={() => onSave(trimmed)} disabled={isProcessing || !trimmed}>
                        {isProcessing ? 'Προσθήκη…' : 'Προσθήκη'}
                    </Button>
                </>
            )}
        >
            <Field label="Ετικέτα" hint="Οι υπάρχουσες ετικέτες δεν αφαιρούνται.">
                <input
                    value={tag}
                    onChange={(event) => setTag(event.target.value)}
                    className={`h-11 max-md:text-base ${INPUT}`}
                    placeholder="π.χ. Έκθεση Αθηνών"
                    autoFocus
                    onKeyDown={(event) => {
                        if (event.key === 'Enter' && trimmed && !isProcessing) onSave(trimmed);
                    }}
                />
            </Field>
        </OrderWindow>
    );
}
