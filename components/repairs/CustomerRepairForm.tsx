import React from 'react';
import QuickRepairForm from './QuickRepairForm';
import { useRepairController } from './useRepairController';

/** Παραλαβή επισκευής από την καρτέλα πελάτη. Φορτώνει δεδομένα μόνο όσο είναι ανοιχτή. */
export default function CustomerRepairForm({ customerId, onClose }: { customerId: string; onClose: () => void }) {
  const ctl = useRepairController({ loadPurchases: true });
  return <QuickRepairForm ctl={ctl} presetCustomerId={customerId} lockCustomer onClose={onClose} />;
}
