import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Product } from '../../../types';
import { buildStockMap, formatGreekNumber, type PickedPiece } from '../../../features/customerService';
import { useInventoryAvailability } from '../../../hooks/api/useInventory';
import { getCatalogSelectionPricing } from '../../../utils/skuProductPicker';
import type { ConsignmentBundle } from '../useServiceController';

/** Η γραμμή που μόλις άλλαξε μένει φωτισμένη για λίγο. */
export function useFlash(duration = 1100): [string | null, (id: string) => void] {
  const [flashId, setFlashId] = useState<string | null>(null);
  const timer = useRef<number>(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const flash = useCallback((id: string) => {
    window.clearTimeout(timer.current);
    setFlashId(id);
    timer.current = window.setTimeout(() => setFlashId(null), duration);
  }, [duration]);
  return [flashId, flash];
}

/** Τιμές καταλόγου για ένα τεμάχιο που μόλις επιλέχθηκε. */
export function piecePricing(products: Product[], piece: PickedPiece): { unitCost: number; unitPrice: number } {
  const { unitCost, unitPrice } = getCatalogSelectionPricing(products, { sku: piece.sku, variant_suffix: piece.variantSuffix || null });
  return { unitCost, unitPrice };
}

/** Ελεύθερο απόθεμα στην αποθήκη προέλευσης, για τις προτάσεις κωδικών. */
export function useWarehouseStock(warehouseId: string): Map<string, number> {
  const { data } = useInventoryAvailability({ refetchOnMount: false });
  return useMemo(() => buildStockMap(data, warehouseId || undefined), [data, warehouseId]);
}

/** «Έχει ήδη 2 τεμ.» όταν ο πελάτης κρατά ήδη τον ίδιο κωδικό σε Παρακαταθήκη. */
export function useAlreadyAtCustomer(bundles: ConsignmentBundle[], customerId: string) {
  const held = useMemo(() => {
    const map = new Map<string, number>();
    if (!customerId) return map;
    for (const bundle of bundles) {
      if (bundle.entry.customer_id !== customerId || !['active', 'partially_settled'].includes(bundle.entry.status)) continue;
      for (const line of bundle.lines) {
        const key = `${line.product_sku}|${line.variant_suffix || ''}`;
        map.set(key, (map.get(key) || 0) + Number(line.pending_quantity || 0));
      }
    }
    return map;
  }, [bundles, customerId]);
  return useCallback((row: { sku: string; variantSuffix: string }) => {
    const quantity = held.get(`${row.sku}|${row.variantSuffix || ''}`);
    return quantity ? `ο πελάτης έχει ήδη ${formatGreekNumber(quantity)} τεμ.` : null;
  }, [held]);
}
