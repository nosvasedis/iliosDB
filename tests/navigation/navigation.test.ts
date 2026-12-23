import { describe, expect, it } from 'vitest';
import { APP_VERSION_LABEL, resolveConnection } from '../../features/navigation/connection';
import { areaLandingPage, withVisit } from '../../features/navigation/recentPages';
import { scoreText, searchVariants } from '../../features/navigation/search';
import { adminNavAreas, adminSettingsItem, mobileAdminDockItems, mobileAdminNavAreas } from '../../surfaces/navConfig';

const online = { isLocalMode: false, isOnline: true, isSyncing: false, pendingCount: 0 };

describe('connection status', () => {
  it('names every state', () => {
    expect(resolveConnection(online)).toEqual({ kind: 'online', label: 'Συνδεδεμένο με το cloud' });
    expect(resolveConnection({ ...online, isLocalMode: true }).kind).toBe('local');
    expect(resolveConnection({ ...online, isOnline: false }).kind).toBe('offline');
    expect(resolveConnection({ ...online, isSyncing: true, pendingCount: 2 }).kind).toBe('syncing');
    expect(resolveConnection({ ...online, pendingCount: 4 })).toEqual({ kind: 'pending', label: '4 εκκρεμείς αλλαγές προς συγχρονισμό' });
    expect(APP_VERSION_LABEL).toBe('IliosERP v1.0');
  });
});

describe('admin areas', () => {
  it('groups the pages into five areas', () => {
    expect(adminNavAreas.map((area) => [area.title, area.items.map((item) => item.id)])).toEqual([
      ['Αρχική', ['dashboard']],
      ['Πωλήσεις', ['orders', 'offers', 'legal', 'deliveries', 'customers', 'sellers']],
      ['Εργαστήριο', ['production', 'consignments', 'repairs']],
      ['Κατάλογος', ['registry', 'inventory', 'collections', 'resources', 'suppliers', 'batch-print']],
      ['Οικονομικά', ['finance', 'pricing', 'pricelist']],
    ]);
    expect(adminSettingsItem.id).toBe('settings');
  });

  it('reaches every phone page from the menu, once', () => {
    const phone = mobileAdminNavAreas.flatMap((area) => area.items.map((item) => item.id));
    expect(new Set(phone).size).toBe(phone.length);
    expect(phone).toEqual(expect.arrayContaining([...adminNavAreas.flatMap((area) => area.items.map((item) => item.id)), 'analytics']));
    expect(mobileAdminDockItems.map((item) => item.id)).toEqual(['dashboard', 'registry', 'orders']);
    mobileAdminDockItems.forEach((item) => expect(phone).toContain(item.id));
  });

  it('returns to the page last used in an area', () => {
    const sales = ['orders', 'offers', 'customers'];
    expect(areaLandingPage(sales, [])).toBe('orders');
    expect(areaLandingPage(sales, ['production', 'customers', 'orders'])).toBe('customers');
    expect(withVisit(['a', 'b', 'c'], 'c')).toEqual(['c', 'a', 'b']);
  });
});

describe('search matching', () => {
  const score = (text: string, query: string) => scoreText(text, searchVariants(query));
  it('ignores accents, case and the final sigma', () => {
    expect(score('Παραγγελίες', 'ΠΑΡΑΓΓΕΛΙΕΣ')).toBe(4);
    expect(score('Αποθήκη & Στοκ', 'στοκ')).toBe(2);
    expect(score('Πελάτες', 'παραγωγή')).toBe(0);
  });
  it('understands the wrong keyboard language, both ways', () => {
    expect(score('Παραγωγή', 'paragvgh')).toBe(4);
    expect(score('Πελάτες', 'pelatew')).toBe(4);
    expect(score('RN001', 'ρν001')).toBe(4);
  });
  it('prefers a beginning over a match in the middle', () => {
    expect(score('Τιμολόγηση', 'τιμο')).toBeGreaterThan(score('Προτιμολόγιο', 'τιμο'));
    expect(score('Κόσμημα Ιωάννου', 'ιωαν κοσμ')).toBe(2);
  });
});
