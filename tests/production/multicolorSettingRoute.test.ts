// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { Gender, MaterialType, ProductionStage, ProductionType, type Material, type Product, type ProductionBatch } from '../../types';
import { enrichProductionBatchesForBoard } from '../../features/production/boardViewModel';
import { getNextProductionStage } from '../../features/production/workflowSelectors';
import { api } from '../../lib/supabase';

// Capture the real dispatch payload at the transport boundary; never connect to a database.
const { rpc } = vi.hoisted(() => ({ rpc: vi.fn(async (_name: string, _args: { p_batches: ProductionBatch[] }) => ({ error: null })) }));
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({
  from: (table: string) => {
    if (!['order_shipments', 'production_batches'].includes(table)) throw new Error(`Unexpected table: ${table}`);
    const result = Promise.resolve({ data: [], error: null });
    return { select: () => ({ eq: () => Object.assign(result, { order: () => result }) }) };
  }, rpc,
}) }));

const doublet = 'Επίχρυσο - Πολύχρωμες Διπλέτες (Κόπερ, Λάπις)';
const zircon = 'Πατίνα - Πολύχρωμα Ζιργκόν';
const materials = [
  { id: 'd', type: MaterialType.Stone, name: '8x10 οβάλ Γυναικεία' },
  { id: 'z', type: MaterialType.Stone, name: '4,00mm ζιργκόν γυναικεία' },
  { id: 'c', type: MaterialType.Cord, name: 'Κορδόνι' },
  { id: 'legacy', type: MaterialType.Stone, name: '4mm LE' },
  { id: 'z-strand', type: MaterialType.Stone, name: 'Ζιργκόν σε σειρά', stones_per_strand: 32 },
] as Material[];
const materialMap = new Map(materials.map((m) => [m.id, m]));
function piece(description: string, ids: string[] = [], sku = 'TEST900'): Product {
  return { sku, gender: Gender.Women, production_type: ProductionType.InHouse,
    variants: [{ suffix: 'PMUL', description: zircon }, { suffix: 'XMUL', description }],
    recipe: ids.map(id => ({ type: 'raw', id, quantity: 1 })),
  } as Product;
}
function onBoard(product: Product, variant_suffix = 'XMUL') {
  const batch = { sku: product.sku, variant_suffix, current_stage: ProductionStage.Casting } as ProductionBatch;
  const [enriched] = enrichProductionBatchesForBoard([batch], new Map([[product.sku, product]]), materialMap, new Map());
  return getNextProductionStage(ProductionStage.Casting, enriched);
}
const skip = ProductionStage.Polishing;
const set = ProductionStage.Setting;

describe('selected multicolour variant on the production route', () => {
  it('resolves sibling finishes individually, not from the first MUL on the product', () => {
    const p = piece(doublet);
    expect(onBoard(p, 'xmul')).toBe(skip);
    expect(onBoard(p, 'PMUL')).toBe(set);
    expect(onBoard(p, 'DMUL')).toBe(set);
  });
  it.each([
    [doublet, [], skip], [doublet, ['c'], skip], [zircon, [], set],
    ['', [], set], ['Πολύχρωμες Πέτρες', [], set], ['Όχι διπλέτες', [], set],
    ['Διπλέτες ή ζιργκόν;', [], set], [doublet, ['d'], skip],
    [doublet, ['z'], set], [doublet, ['d', 'z'], set], [zircon, ['d'], set],
    ['', ['d'], skip], ['', ['d', 'z'], set], [doublet, ['legacy'], set],
    [doublet, ['unresolved'], set], [doublet, ['z-strand'], set],
  ] as [string, string[], ProductionStage][])('routes %j with recipe %j to %s', (description, ids, expected) => {
    expect(onBoard(piece(description, ids))).toBe(expected);
  });
  it('never skips an explicitly required SKU or changes unrelated stone routes', () => {
    expect(onBoard(piece(doublet, [], 'RN102'))).toBe(set);
    expect(onBoard(piece(doublet), 'XKO')).toBe(set);
    expect(onBoard(piece(doublet), 'XCO')).toBe(skip);
  });
  it('writes the same route as the board, for both stock-reserved and production quantities', async () => {
    const p = piece(doublet);
    const items = ['XMUL', 'PMUL', 'DMUL'].map((variant) => ({ sku: p.sku, variant, qty: 2, line_id: `line-${variant}` }));
    await api.sendPartialOrderToProduction('test-order', items, [p], materials, [
      { sku: p.sku, variant_suffix: 'XMUL', qty: 1, line_id: 'line-XMUL' },
    ]);
    expect(rpc).toHaveBeenCalledOnce();
    const [method, { p_batches: rows }] = rpc.mock.calls[0];
    expect(method).toBe('dispatch_order_to_production_inventory_v1');
    expect(rows.map((row) => [row.variant_suffix, row.quantity, row.requires_setting])).toEqual([
      ['XMUL', 1, false], ['XMUL', 1, false], ['PMUL', 2, true], ['DMUL', 2, true],
    ]);
    for (const row of rows) expect(onBoard(p, row.variant_suffix!)).toBe(row.requires_setting ? set : skip);
  });
});
