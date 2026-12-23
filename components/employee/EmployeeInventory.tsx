import React from 'react';
import { useProducts } from '../../hooks/api/useProducts';
import InventoryWorkspace from '../inventory/InventoryWorkspace';
import { useViewport } from '../shell/viewport';

/** Employee inventory uses the same balances and permitted operations as admin. */
export default function EmployeeInventory() {
  const { data: products = [] } = useProducts({ staleTime: 60_000 });
  const { isDesktop } = useViewport();
  return <InventoryWorkspace products={products} compact={!isDesktop} />;
}
