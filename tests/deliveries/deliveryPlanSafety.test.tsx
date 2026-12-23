// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import DeliveryDetailPanel from '../../components/deliveries/DeliveryDetailPanel';
import DeliveryPlannerModal from '../../components/deliveries/DeliveryPlannerModal';

const ui = vi.hoisted(() => ({ confirm: vi.fn(), showToast: vi.fn() }));
vi.mock('../../components/UIProvider', () => ({ useUI: () => ui }));

beforeEach(() => { ui.confirm.mockReset(); });
afterEach(cleanup);

const order = { id: 'order-123456', customer_name: 'Κόσμημα Ιωάννου', status: 'Pending', items: [], created_at: '2026-10-01T10:00:00Z' } as any;
const plan = { id: 'plan-1', order_id: order.id, plan_status: 'active', planning_mode: 'exact', target_at: '2026-10-26T12:00:00Z' } as any;
const item = { order, plan, reminders: [], pending_reminders: [], call_reasons: [], suggestions: [], matched_keywords: [], nameday_matches: [], urgency: 'scheduled', is_ready: false, needs_call: false } as any;

function renderPanel() {
  const onDeletePlan = vi.fn();
  const noop = vi.fn();
  render(<DeliveryDetailPanel item={item} onEditPlan={noop} onOpenOrder={noop} onMarkDelivered={noop} onDeletePlan={onDeletePlan} onCompleteReminder={noop} onSnoozeReminder={noop} loadingReminders={new Set()} />);
  return onDeletePlan;
}

it('deletes a delivery plan only after a destructive confirmation that names it', async () => {
  const onDeletePlan = renderPanel();
  ui.confirm.mockResolvedValueOnce(false);
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Διαγραφή' })); });
  expect(ui.confirm).toHaveBeenCalledWith(expect.objectContaining({ isDestructive: true, message: expect.stringContaining('Κόσμημα Ιωάννου') }));
  expect(onDeletePlan).not.toHaveBeenCalled();

  ui.confirm.mockResolvedValueOnce(true);
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Διαγραφή' })); });
  expect(onDeletePlan).toHaveBeenCalledExactlyOnceWith(item);
});

function renderPlanner(onSave: () => Promise<void>) {
  const onClose = vi.fn();
  render(<DeliveryPlannerModal isOpen orders={[order]} customers={[]} existingPlan={plan} onSave={onSave} onClose={onClose} />);
  return onClose;
}

it('sends the plan once on a double click and cannot be closed until it finishes', async () => {
  let finish = () => {};
  const onSave = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
  const onClose = renderPlanner(onSave);
  const save = screen.getByRole('button', { name: 'Αποθήκευση' });
  // Both clicks land before React redraws the button as disabled.
  act(() => { save.click(); save.click(); });
  expect(onSave).toHaveBeenCalledTimes(1);
  expect((save as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole('button', { name: 'Ακύρωση' }) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole('button', { name: 'Κλείσιμο' }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(onClose).not.toHaveBeenCalled();
  await act(async () => { finish(); });
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('stays open with the reason and can retry when saving fails', async () => {
  const onSave = vi.fn().mockRejectedValueOnce(new Error('Χωρίς σύνδεση')).mockResolvedValueOnce(undefined);
  const onClose = renderPlanner(onSave);
  fireEvent.click(screen.getByRole('button', { name: 'Αποθήκευση' }));
  expect((await screen.findByRole('alert')).textContent).toContain('Χωρίς σύνδεση');
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Αποθήκευση' }));
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  expect(onSave).toHaveBeenCalledTimes(2);
});
