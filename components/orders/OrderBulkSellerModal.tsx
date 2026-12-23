import { useRestartDraft } from '../../hooks/useRestartBlocker';
import { formatNumber } from '../../utils/numberFormat';
import React, { useState } from 'react';
import { UserCheck } from 'lucide-react';
import { SellerPicker } from '../OrderBuilder/SellerPicker';
import { Button } from '../ui/kit';
import { OrderWindow } from './OrderWindow';

export function OrderBulkSellerModal({
    count,
    isProcessing,
    onClose,
    onSave,
}: {
    count: number;
    isProcessing: boolean;
    onClose: () => void;
    onSave: (seller: {
        sellerId: string | undefined;
        sellerName: string | undefined;
        commission: number | undefined;
    }) => void;
}) {
    const [sellerId, setSellerId] = useState<string | undefined>(undefined);
    const [sellerName, setSellerName] = useState<string | undefined>(undefined);
    const [commission, setCommission] = useState<number | undefined>(undefined);
    useRestartDraft('Πλασιέ παραγγελιών', { sellerId, sellerName, commission });

    return (
        <OrderWindow
            title="Μαζική ανάθεση πλασιέ"
            description={`Θα εφαρμοστεί σε ${formatNumber(count)} παραγγελίες`}
            icon={UserCheck}
            onClose={onClose}
            closeDisabled={isProcessing}
            layer="z-350"
            width="max-w-md"
            // Room for the seller list, which opens under the field.
            bodyClassName="min-h-88 p-5"
            footer={(
                <>
                    <Button variant="quiet" onClick={onClose} disabled={isProcessing}>Ακύρωση</Button>
                    <Button variant="primary" onClick={() => onSave({ sellerId, sellerName, commission })} disabled={isProcessing}>
                        {isProcessing ? 'Αποθήκευση…' : 'Αποθήκευση'}
                    </Button>
                </>
            )}
        >
            <SellerPicker
                selectedSellerId={sellerId}
                selectedSellerName={sellerName}
                commissionPercent={commission}
                onSellerChange={(id, name, defaultCommission) => {
                    setSellerId(id);
                    setSellerName(name);
                    if (defaultCommission != null) setCommission(defaultCommission);
                }}
                onCommissionChange={setCommission}
            />
        </OrderWindow>
    );
}
