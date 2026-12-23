import type { Product } from '../../types';
import { normalizeInventorySizeInfo } from './posting';
import type { InventoryAvailability } from './types';

/** One code (product and variant) with everything the warehouse knows about it. */
export interface InventoryVariantItem {
  key: string;
  productSku: string;
  variantSuffix: string;
  product?: Product;
  /** Balances in manual warehouses (the consignment location excluded). */
  rows: InventoryAvailability[];
  onHand: number;
  available: number;
  reserved: number;
  atCustomers: number;
  /** Pieces that open orders still wait for, in any size. */
  demand: number;
  /** The same, by size in its shared spelling. */
  demandBySize: ReadonlyMap<string, number>;
}

export interface ShelfEntry {
  item: InventoryVariantItem;
  /** Pieces at this place only. */
  quantity: number;
  reserved: number;
  rows: InventoryAvailability[];
}

export interface Shelf {
  id: string;
  name: string;
  quantity: number;
  entries: ShelfEntry[];
}

export const inventoryVariantKey = (productSku: string, variantSuffix: string) => `${productSku}::${variantSuffix}`;

const collator = new Intl.Collator('el-GR', { numeric: true });

export function buildInventoryItems(rows: InventoryAvailability[], productsBySku: ReadonlyMap<string, Product>, consignmentWarehouseId: string): InventoryVariantItem[] {
  const map = new Map<string, InventoryVariantItem & { demandBySize: Map<string, number> }>();
  rows.forEach((row) => {
    const key = inventoryVariantKey(row.productSku, row.variantSuffix);
    let item = map.get(key);
    if (!item) {
      item = { key, productSku: row.productSku, variantSuffix: row.variantSuffix, product: productsBySku.get(row.productSku), rows: [], onHand: 0, available: 0, reserved: 0, atCustomers: 0, demand: 0, demandBySize: new Map() };
      map.set(key, item);
    }
    if (row.outstandingDemand > 0) {
      const size = normalizeInventorySizeInfo(row.sizeInfo);
      item.demand += row.outstandingDemand;
      item.demandBySize.set(size, (item.demandBySize.get(size) || 0) + row.outstandingDemand);
    }
    if (row.warehouseId === consignmentWarehouseId) {
      item.atCustomers += row.onHand;
      return;
    }
    item.rows.push(row);
    item.onHand += row.onHand;
    item.available += row.available;
    item.reserved += row.reserved;
  });
  return Array.from(map.values()).sort((left, right) => (
    collator.compare(left.productSku, right.productSku) || collator.compare(left.variantSuffix, right.variantSuffix)
  ));
}

/** What stands on each shelf. A code kept at two places is on both, each time with the pieces that are there. */
export function buildShelves(items: InventoryVariantItem[], places: ReadonlyArray<{ id: string; name: string }>): Shelf[] {
  const shelves = new Map<string, Shelf>(places.map((place) => [place.id, { ...place, quantity: 0, entries: [] }]));
  items.forEach((item) => {
    const byPlace = new Map<string, ShelfEntry>();
    item.rows.forEach((row) => {
      if (row.onHand === 0 && row.reserved === 0) return;
      const entry = byPlace.get(row.warehouseId) || { item, quantity: 0, reserved: 0, rows: [] };
      entry.quantity += row.onHand;
      entry.reserved += row.reserved;
      entry.rows.push(row);
      byPlace.set(row.warehouseId, entry);
    });
    byPlace.forEach((entry, id) => {
      const shelf = shelves.get(id) || { id, name: entry.rows[0].warehouseName, quantity: 0, entries: [] };
      shelf.quantity += entry.quantity;
      shelf.entries.push(entry);
      shelves.set(id, shelf);
    });
  });
  return Array.from(shelves.values());
}

/**
 * The free pieces that open orders wait for: size by size, and never more than the orders ask.
 * `onHand` of a returned row is the part of its pieces that is wanted.
 */
export function wantedRows(item: InventoryVariantItem): InventoryAvailability[] {
  const open = new Map(item.demandBySize);
  return item.rows.flatMap((row) => {
    const size = normalizeInventorySizeInfo(row.sizeInfo);
    const wanted = Math.min(Math.max(0, row.available), open.get(size) || 0);
    if (wanted <= 0) return [];
    open.set(size, (open.get(size) || 0) - wanted);
    return [{ ...row, onHand: wanted }];
  });
}

/** What can go to an open order right now. */
export function buildWantedEntries(items: InventoryVariantItem[]): ShelfEntry[] {
  return items.flatMap((item) => {
    const rows = wantedRows(item);
    return rows.length > 0 ? [{ item, quantity: rows.reduce((sum, row) => sum + row.onHand, 0), reserved: 0, rows }] : [];
  });
}
