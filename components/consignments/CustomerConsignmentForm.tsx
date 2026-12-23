import React from 'react';
import QuickConsignmentForm from './QuickConsignmentForm';
import { useConsignmentController } from './useConsignmentController';

/** Νέα παρακαταθήκη από την καρτέλα πελάτη. Φορτώνει δεδομένα μόνο όσο είναι ανοιχτή. */
export default function CustomerConsignmentForm({ customerId, onClose }: { customerId: string; onClose: () => void }) {
  const ctl = useConsignmentController({ loadOrders: true });
  return <QuickConsignmentForm ctl={ctl} presetCustomerId={customerId} lockCustomer onClose={onClose} />;
}
