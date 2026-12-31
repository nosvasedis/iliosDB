import { describe, expect, it } from 'vitest';
import {
  getProductionVirtualDomRowKey,
  getProductionVirtualRowsLayoutKey,
} from '../../components/production/VirtualizedProductionBatchGroups';

describe('VirtualizedProductionBatchGroups', () => {

  it('versions virtual row DOM keys when grouping or sorting changes so measured heights reset', () => {
    const rows = [
      { type: 'level', key: 'level:customer-a' },
      { type: 'collection', key: 'collection:customer-a:shirts' },
      { type: 'batch', key: 'batch:batch-1' },
    ];

    const customerLayoutKey = getProductionVirtualRowsLayoutKey('customer', 'alpha', rows);
    const genderLayoutKey = getProductionVirtualRowsLayoutKey('gender', 'alpha', rows);
    const newestLayoutKey = getProductionVirtualRowsLayoutKey('customer', 'newest', rows);

    expect(genderLayoutKey).not.toBe(customerLayoutKey);
    expect(newestLayoutKey).not.toBe(customerLayoutKey);
    expect(getProductionVirtualDomRowKey(customerLayoutKey, 'batch:batch-1')).not.toBe(
      getProductionVirtualDomRowKey(genderLayoutKey, 'batch:batch-1'),
    );
  });
});
