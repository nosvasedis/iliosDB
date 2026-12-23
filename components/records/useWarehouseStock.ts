import { useMemo } from 'react';
import { buildStockMap } from '../../features/records';
import { useInventoryAvailability } from '../../hooks/api/useInventory';

/** Ελεύθερο απόθεμα στην αποθήκη προέλευσης, για τις προτάσεις κωδικών. */
export function useWarehouseStock(warehouseId: string): Map<string, number> {
  const { data } = useInventoryAvailability({ refetchOnMount: false });
  return useMemo(() => buildStockMap(data, warehouseId || undefined), [data, warehouseId]);
}
