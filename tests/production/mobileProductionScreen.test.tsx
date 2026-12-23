// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const updateBatchStage = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
const batch = vi.hoisted(() => ({
  id: 'b1', sku: 'RN001', variant_suffix: 'P', quantity: 4, current_stage: 'Waxing', type: 'Νέα', order_id: 'ORD-1',
  created_at: new Date().toISOString(), updated_at: new Date().toISOString(), requires_setting: false,
}));

vi.mock('../../components/UIProvider', () => ({ useUI: () => ({ showToast: vi.fn(), confirm: vi.fn().mockResolvedValue(true) }) }));
vi.mock('../../components/finance/StageAssignmentPrompt', () => ({ useStageAssignmentPrompt: () => ({ promptAssignment: vi.fn(), assignmentPrompt: null }) }));
vi.mock('../../hooks/api/useMaterials', () => ({ useMaterials: () => ({ data: [], isLoading: false }) }));
vi.mock('../../hooks/api/useMolds', () => ({ useMolds: () => ({ data: [], isLoading: false }) }));
vi.mock('../../hooks/api/useOrders', () => ({ useOrdersWithItems: () => ({ data: [{ id: 'ORD-1', customer_name: 'Πελάτης Α', items: [] }] }) }));
vi.mock('../../hooks/api/useProductionBatches', () => ({
  useProductionBatches: () => ({ data: [batch], isLoading: false }),
  useBatchStageHistoryEntries: () => ({ data: [] }),
  useProductionTimingContext: () => null,
}));
vi.mock('../../features/production', () => ({
  productionKeys: { batches: () => ['batches'], boardBatches: () => ['board'] },
  productionRepository: { updateBatchStage },
}));
vi.mock('../../lib/queryInvalidation', () => ({ invalidateProductionBatches: vi.fn().mockResolvedValue(undefined) }));

import MobileProduction from '../../components/mobile/MobileProduction';
import type { Product } from '../../types';
import { ProductionStage } from '../../types';

const products = [{ sku: 'RN001', category: 'Δαχτυλίδι', recipe: [], variants: [], molds: [], secondary_weight_g: 0, weight_g: 3 }] as unknown as Product[];

beforeEach(() => {
  batch.current_stage = ProductionStage.Waxing;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MobileProduction allProducts={products} onPrintAggregated={vi.fn()} onPrintPreparation={vi.fn()} onPrintTechnician={vi.fn()} />
    </QueryClientProvider>,
  );
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const button = (name: RegExp) => screen.getByRole('button', { name });

describe('phone production screen', () => {
  it('moves a batch from its stage list through the stage and quantity sheets', async () => {
    fireEvent.click(screen.getByRole('tab', { name: /^Διαλογή/ }));
    fireEvent.click(button(/^Μετακίνηση$/));
    fireEvent.click(button(/^Τεχνίτης: στον τεχνίτη/));
    await act(async () => { fireEvent.click(button(/^Επιβεβαίωση$/)); });
    expect(updateBatchStage).toHaveBeenCalledWith('b1', ProductionStage.Polishing, undefined, false);
  });

  it('opens the batch window from a search result and the stage sheet from there', async () => {
    fireEvent.change(screen.getByLabelText('Εύρεση παρτίδας'), { target: { value: 'RN001' } });
    fireEvent.click(await screen.findByRole('button', { name: /RN001.*Πελάτης Α/ }));
    expect(screen.getByText('Απαιτούμενα λάστιχα')).toBeTruthy();
    fireEvent.click(button(/^Μετακίνηση$/));
    expect(screen.getByText('Τρέχον στάδιο')).toBeTruthy();
  });
});
