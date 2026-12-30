// Synthetic development fixture: both settings screens with pretend data. Nothing leaves the page. ?desktop shows the wide one.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '../../index.css';
import { api, supabase } from '../../lib/supabase';
import { INITIAL_SETTINGS } from '../../constants';
import { AuthContext } from '../../components/AuthContext';
import SettingsPage from '../../components/SettingsPage';
import { UIProvider } from '../../components/UIProvider';
import MobileLayout from '../../components/mobile/MobileLayout';
import MobileSettings from '../../components/mobile/MobileSettings';
import type { DockItem } from '../../components/navigation/PhoneDock';
import { House } from 'lucide-react';

let saved = { ...INITIAL_SETTINGS, silver_price_gram: 1.1, last_calc_silver_price: 1.0 };
Object.assign(api, { getSettings: async () => saved, updateSettings: async (next: typeof saved) => { saved = next; } });
(supabase as any).rpc = () => ({
  abortSignal: async () => ({ error: null, status: 200, data: {
    profiles: { sato: { enabled: true, online: true }, tsc: { enabled: true, online: false } },
    stations: [{ fingerprint: 'a', title: 'Εργαστήριο', seen: new Date().toISOString(), devices: ['tsc'] }],
    jobs: ['spooled', 'error', 'expired', 'claimed'].map((state, i) => ({ id: String(i), state, created: new Date().toISOString(), model: i % 2 ? 'sato' : 'tsc', copies: i + 1 })),
  } }),
});

const auth = { profile: { full_name: 'Δοκιμαστικός χρήστης', email: 'test@example.com' }, signOut: () => undefined } as any;
const dock = ['Αρχική', 'Παραγγελίες', 'Παραγωγή', 'Μενού'].map((label, i) => ({ id: String(i), label, icon: House, onSelect: () => undefined, onClick: () => undefined })) as unknown as DockItem[];
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={new QueryClient()}><AuthContext.Provider value={auth}><UIProvider>
    {location.search === '?desktop' ? <div className="p-6"><SettingsPage /></div> : <MobileLayout activePage="settings" dockItems={dock}><MobileSettings /></MobileLayout>}
  </UIProvider></AuthContext.Provider></QueryClientProvider>,
);
