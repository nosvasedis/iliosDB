// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import NavRail from '../../components/navigation/NavRail';
import CommandSearch from '../../components/navigation/CommandSearch';
import PhoneDock from '../../components/navigation/PhoneDock';
import { useSearchShortcut } from '../../components/navigation/useSearchShortcut';
import { clearOpenRequest, requestOpen, useOpenRequest } from '../../features/navigation/openRequest';
import { adminNavAreas, adminSettingsItem } from '../../surfaces/navConfig';
import type { AdminPage } from '../../surfaces/pageIds';

vi.mock('../../hooks/api/useOrders', () => ({
  useOrdersWithItems: () => ({ data: [
    { id: 'ORD-261201-001', customer_name: 'Κόσμημα Ιωάννου', created_at: '2026-12-01T10:00:00Z' },
    { id: 'ORD-261215-002', customer_name: 'Κόσμημα Ιωάννου', created_at: '2026-12-15T10:00:00Z' },
  ], isLoading: false }),
  useCustomers: () => ({ data: [{ id: 'c1', full_name: 'Κόσμημα Ιωάννου', phone: '2101234567' }] }),
}));

const connection = { isLocalMode: false, isOnline: true, isSyncing: false, pendingCount: 0 };
let wide = true;
beforeEach(() => {
  localStorage.clear();
  clearOpenRequest();
  wide = true;
  window.matchMedia = ((media: string) => ({ matches: wide, media, addEventListener() {}, removeEventListener() {} })) as any;
});
afterEach(cleanup);

const renderRail = (props: Partial<React.ComponentProps<typeof NavRail<AdminPage>>> = {}) => {
  const onNavigate = vi.fn();
  render(
    <NavRail<AdminPage>
      entries={adminNavAreas} activePage="dashboard" onNavigate={onNavigate} settingsItem={adminSettingsItem}
      connection={connection} dockStorageKey="docked" {...props}
    />,
  );
  return onNavigate;
};
const pointer = (element: Element, pointerType: string) => {
  const event = new Event('pointerdown', { bubbles: true });
  Object.defineProperty(event, 'pointerType', { value: pointerType });
  fireEvent(element, event);
};

it('a click on an area opens the page last used there', () => {
  const onNavigate = renderRail({ recentPages: ['dashboard', 'customers', 'orders'] });
  fireEvent.click(screen.getByRole('button', { name: 'Πωλήσεις' }));
  expect(onNavigate).toHaveBeenCalledWith('customers');
});

it('a finger opens the pages first, and a page closes them', () => {
  const onNavigate = renderRail();
  const area = screen.getByRole('button', { name: 'Κατάλογος' });
  pointer(area, 'touch');
  fireEvent.click(area);
  expect(onNavigate).not.toHaveBeenCalled();
  fireEvent.click(within(screen.getByRole('group', { name: 'Κατάλογος' })).getByRole('button', { name: 'Συλλογές' }));
  expect(onNavigate).toHaveBeenCalledWith('collections');
  expect(screen.queryByRole('group', { name: 'Κατάλογος' })).toBeNull();
});

it('works from the keyboard: right arrow in, Escape back', () => {
  renderRail();
  const area = screen.getByRole('button', { name: 'Εργαστήριο' });
  area.focus();
  fireEvent.keyDown(area, { key: 'ArrowRight' });
  expect(document.activeElement?.textContent).toBe('Παραγωγή');
  fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
  expect(document.activeElement?.textContent).toBe('Παρακαταθήκες');
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  expect(screen.queryByRole('group', { name: 'Εργαστήριο' })).toBeNull();
  expect(document.activeElement).toBe(area);
});

it('remembers the pinned column', () => {
  localStorage.setItem('docked', '1');
  renderRail({ activePage: 'orders' });
  expect(within(screen.getByRole('group', { name: 'Πωλήσεις' })).getByRole('button', { name: 'Παραγγελίες' }).getAttribute('aria-current')).toBe('page');
  fireEvent.click(screen.getByRole('button', { name: 'Απόκρυψη στήλης σελίδων' }));
  expect(localStorage.getItem('docked')).toBe('0');
});

it('keeps the width for the work on a small screen, even when the column is pinned', () => {
  localStorage.setItem('docked', '1');
  wide = false;
  renderRail({ activePage: 'orders' });
  expect(screen.queryByRole('group', { name: 'Πωλήσεις' })).toBeNull();
});

it('shows pages of one-page entries without a panel', () => {
  const onNavigate = renderRail({ entries: [{ id: 'orders', title: 'Παραγγελίες', icon: adminNavAreas[1].icon, items: [adminNavAreas[1].items[0]] }] });
  fireEvent.click(screen.getByRole('button', { name: 'Παραγγελίες' }));
  expect(onNavigate).toHaveBeenCalledWith('orders');
});

const renderSearch = () => {
  const spies = { onNavigate: vi.fn(), onOpenOrder: vi.fn(), onOpenCustomer: vi.fn(), onOpenProduct: vi.fn(), onClose: vi.fn(), newOrder: vi.fn() };
  render(
    <CommandSearch<AdminPage>
      areas={adminNavAreas} extraPages={[adminSettingsItem]} recentPages={['dashboard', 'production', 'orders']} activePage="dashboard"
      actions={[{ id: 'new', label: 'Νέα παραγγελία', icon: adminNavAreas[1].icon, run: spies.newOrder }]}
      products={[{ sku: 'RN001', category: 'Δαχτυλίδι', image_url: null } as any]} {...spies}
    />,
  );
  return spies;
};
const type = (value: string) => act(async () => { fireEvent.change(screen.getByRole('combobox'), { target: { value } }); });

it('search starts from the recent pages and leaves out the current one', () => {
  renderSearch();
  const recent = within(screen.getByRole('group', { name: 'Πρόσφατα' })).getAllByRole('option').map((option) => option.textContent);
  expect(recent).toHaveLength(2);
  expect(recent[0]).toContain('Παραγωγή');
});

it('search finds a customer with their orders, newest first, and opens the chosen one', async () => {
  const spies = renderSearch();
  await type('ιωαννου');
  expect(within(screen.getByRole('group', { name: 'Πελάτες' })).getAllByRole('option')).toHaveLength(1);
  const orders = within(screen.getByRole('group', { name: 'Παραγγελίες' })).getAllByRole('option');
  expect(orders[0].textContent).toContain('261215-002');
  fireEvent.click(orders[0]);
  expect(spies.onOpenOrder).toHaveBeenCalledWith('ORD-261215-002');
  expect(spies.onClose).toHaveBeenCalled();
});

it('Enter opens the best match', async () => {
  const spies = renderSearch();
  await type('ρν001');
  fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' });
  expect(spies.onOpenProduct).toHaveBeenCalledWith(expect.objectContaining({ sku: 'RN001' }));
});

it('a request waits until the page is ready and is answered once', () => {
  const handler = vi.fn();
  const Page = ({ ready }: { ready: boolean }) => { useOpenRequest('order', ready, handler); return null; };
  requestOpen({ kind: 'order', id: 'o1' });
  const view = render(<Page ready={false} />);
  expect(handler).not.toHaveBeenCalled();
  view.rerender(<Page ready />);
  expect(handler).toHaveBeenCalledExactlyOnceWith({ kind: 'order', id: 'o1' });
  act(() => requestOpen({ kind: 'order', id: 'o2' }));
  expect(handler).toHaveBeenLastCalledWith({ kind: 'order', id: 'o2' });
  view.unmount();
  render(<Page ready />);
  expect(handler).toHaveBeenCalledTimes(2);
});

it('Ctrl+K works on the Greek keyboard, but not over an open window', () => {
  const open = vi.fn();
  const Page = ({ modal }: { modal: boolean }) => { useSearchShortcut(open); return modal ? <div aria-modal="true" /> : null; };
  const view = render(<Page modal={false} />);
  fireEvent.keyDown(window, { code: 'KeyK', key: 'κ', ctrlKey: true });
  expect(open).toHaveBeenCalledTimes(1);
  view.rerender(<Page modal />);
  fireEvent.keyDown(window, { code: 'KeyK', key: 'κ', ctrlKey: true });
  expect(open).toHaveBeenCalledTimes(1);
});

it('the dock marks the current page and runs its action', () => {
  const onSelect = vi.fn();
  const find = vi.fn();
  const icon = adminNavAreas[0].icon;
  render(<PhoneDock items={[{ id: 'a', label: 'Αρχική', icon, active: true, onSelect }, { id: 'b', label: 'Μενού', icon, active: false, badge: 3, opensWindow: true, onSelect }]} action={{ label: 'Αναζήτηση παντού', icon, tone: 'find', onSelect: find }} />);
  expect(screen.getByRole('button', { name: 'Αρχική' }).getAttribute('aria-current')).toBe('page');
  expect(screen.getByRole('button', { name: /Μενού/ }).textContent).toContain('3');
  fireEvent.click(screen.getByRole('button', { name: 'Αναζήτηση παντού' }));
  expect(find).toHaveBeenCalled();
});
