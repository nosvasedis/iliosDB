import { describe, expect, it } from 'vitest';
import { buildPurchaseChips, nextRepairAction, repairColumn, repairOutstanding } from '../../features/repairs';

describe('Επισκευές — πίνακας', () => {
  it('τοποθετεί κάθε επισκευή στη σωστή στήλη', () => {
    expect(repairColumn({ status: 'received' })).toBe('received');
    expect(repairColumn({ status: 'received' }, true)).toBe('production');
    expect(repairColumn({ status: 'in_production' }, true, true)).toBe('on_hold');
    expect(repairColumn({ status: 'quality_check' })).toBe('quality');
    expect(repairColumn({ status: 'ready_for_return' })).toBe('ready');
    expect(repairColumn({ status: 'delivered' })).toBe('history');
    expect(repairColumn({ status: 'irreparable' })).toBe('history');
  });

  it('προτείνει μία επόμενη ενέργεια', () => {
    expect(nextRepairAction({ status: 'received' }, false)).toBe('send-to-production');
    expect(nextRepairAction({ status: 'in_production' }, true)).toBe('open-production');
    expect(nextRepairAction({ status: 'in_production' }, true, true)).toBe('resume');
    expect(nextRepairAction({ status: 'quality_check' }, false)).toBe('quality');
    expect(nextRepairAction({ status: 'ready_for_return' }, false)).toBe('deliver');
    expect(nextRepairAction({ status: 'delivered' }, false)).toBe('rework');
    expect(nextRepairAction({ status: 'cancelled' }, false)).toBeNull();
  });

  it('υπολογίζει υπόλοιπο μόνο για χρεώσιμες', () => {
    expect(repairOutstanding({ charge_type: 'chargeable', amount: 30, paid_amount: 10 })).toBe(20);
    expect(repairOutstanding({ charge_type: 'warranty', amount: 30, paid_amount: 0 })).toBe(0);
    expect(repairOutstanding(undefined)).toBe(0);
  });

  it('φτιάχνει προτάσεις από αγορές του πελάτη, νεότερες πρώτα', () => {
    const chips = buildPurchaseChips(
      'c',
      [
        { id: 'old', customer_id: 'c', created_at: '2025-01-01', items: [{ sku: 'A', line_id: '1' }] },
        { id: 'new', customer_id: 'c', created_at: '2026-01-01', items: [{ sku: 'B', line_id: '2' }] },
        { id: 'x', customer_id: 'other', items: [{ sku: 'Z', line_id: '3' }] },
      ],
      [{ id: 's', customerId: 'c', sku: 'K', variantSuffix: '', sizeInfo: '', soldAt: '2026-02-01' }],
    );
    expect(chips.map((chip) => chip.sku)).toEqual(['B', 'A', 'K']);
    expect(chips[2]).toMatchObject({ source: 'consignment', settlementId: 's' });
    expect(buildPurchaseChips('', [], [])).toEqual([]);
  });
});
