import { useCallback, useMemo } from 'react';
import { useAuth } from '../AuthContext';
import { useUI } from '../UIProvider';
import { useCustomers } from '../../hooks/api/useOrders';
import { useProducts } from '../../hooks/api/useProducts';
import { useSellers } from '../../hooks/api/useSellers';
import { useWarehouses } from '../../hooks/api/useWarehouses';
import { SYSTEM_IDS } from '../../lib/supabase';

/** Πελάτες, προϊόντα, αποθήκες και δικαιώματα: ό,τι χρειάζεται κάθε οθόνη εγγραφών πελάτη. */
export function useRecordEnvironment() {
  const { profile } = useAuth();
  const { showToast, confirm } = useUI();
  const { data: customers = [] } = useCustomers();
  const { data: products = [] } = useProducts();
  const { data: warehouses = [] } = useWarehouses();
  const { data: sellers = [] } = useSellers();

  const role = profile?.role;
  const isSeller = role === 'seller';

  const customerById = useMemo(() => new Map(customers.map((customer) => [customer.id, customer])), [customers]);
  const sellerById = useMemo(() => new Map(sellers.map((seller) => [seller.id, seller])), [sellers]);
  const productBySku = useMemo(() => new Map(products.map((product) => [product.sku, product])), [products]);
  const customerName = useCallback((id?: string | null) => customerById.get(id || '')?.full_name || 'Άγνωστος πελάτης', [customerById]);
  const sourceWarehouses = useMemo(
    () => warehouses.filter((warehouse) => ![SYSTEM_IDS.CONSIGNMENTS, SYSTEM_IDS.RETURN_INSPECTION].includes(warehouse.id)),
    [warehouses],
  );

  /** Εκτελεί μια ενέργεια και λέει στον χρήστη πώς πήγε. */
  const attempt = useCallback(async (action: () => Promise<unknown>, success: string): Promise<boolean> => {
    try {
      await action();
      showToast(success, 'success');
      return true;
    } catch (actionError) {
      showToast(actionError instanceof Error ? actionError.message : 'Η ενέργεια δεν ολοκληρώθηκε.', 'error');
      return false;
    }
  }, [showToast]);

  return {
    profile, isStore: role === 'user', isSeller, isAdmin: role === 'admin', canSeeCost: !isSeller,
    defaultSellerId: isSeller ? profile?.id : undefined,
    customers, products, warehouses, sourceWarehouses, customerById, sellerById, productBySku, customerName,
    confirm, showToast, attempt,
  };
}
