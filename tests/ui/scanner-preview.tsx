// Synthetic development fixture: the phone order builder with a pretend camera. Nothing leaves the page.
// window.scene decides what the camera sees: { code, x, y, blur, shake }; code null shows an empty table.
import React from 'react';
import { createRoot } from 'react-dom/client';
import QRCode from 'qrcode';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '../../index.css';
import { AuthContext } from '../../components/AuthContext';
import { UIProvider } from '../../components/UIProvider';
import MobileOrderBuilder from '../../components/mobile/MobileOrderBuilder';
import { api } from '../../lib/supabase';
import { ProductPhotoViewer } from '../../components/products/ProductPhoto';
import type { Product } from '../../types';

Object.assign(api, { getCustomers: async () => [], getCollections: async () => [], getOrders: async () => [], getProducts: async () => [] });

const scene = { code: null as string | null, x: 0, y: 0, blur: 0, shake: 0, cameraOpens: 0, stream: null as MediaStream | null };
(window as any).scene = scene;

const canvas = document.createElement('canvas');
canvas.width = 1080;
canvas.height = 1440;
const context = canvas.getContext('2d')!;
const codes = new Map<string, HTMLCanvasElement>();
const codeImage = (text: string) => {
  let image = codes.get(text);
  if (!image) {
    image = document.createElement('canvas');
    void QRCode.toCanvas(image, text, { errorCorrectionLevel: 'H', width: 220, margin: 2 });
    codes.set(text, image);
  }
  return image;
};
window.setInterval(() => {
  context.filter = 'none';
  context.fillStyle = '#8d8274';
  context.fillRect(0, 0, canvas.width, canvas.height);
  if (!scene.code) return;
  const time = performance.now() / 1000;
  const x = 540 + scene.x + Math.sin(time * 9) * scene.shake;
  const y = 640 + scene.y + Math.cos(time * 7) * scene.shake;
  context.filter = scene.blur ? `blur(${scene.blur}px)` : 'none';
  context.drawImage(codeImage(scene.code), x - 110, y - 110);
}, 33);
Object.defineProperty(navigator, 'mediaDevices', { value: {
  getUserMedia: async () => { scene.cameraOpens += 1; scene.stream = canvas.captureStream(30); return scene.stream; },
  enumerateDevices: async () => [],
} });

const product = (sku: string, category: string, extra: Partial<Product> = {}) => ({
  sku, prefix: sku.slice(0, 2), category, description: category, image_url: null, collections: [], is_component: false,
  variants: [], selling_price: 40, active_price: 10, draft_price: 10, gender: 'Women', recipe: [], molds: [], ...extra,
} as unknown as Product);
const products = [
  ...['SK005', 'SK006', 'SK010', 'SK012', 'SK015', 'SK021', 'SK050', 'SK051', 'SK102'].map((sku, i) => product(sku, 'Σκουλαρίκια', { image_url: i % 3 ? '/logo.png' : null, variants: ['', 'P', 'PAK', 'X', 'XLR', 'DLA'].slice(0, 6 - i % 4).map((suffix) => ({ suffix, description: '', selling_price: 38 + i })) as Product['variants'] })),
  product('DA012', 'Δαχτυλίδι', { variants: [{ suffix: 'P', description: '', selling_price: 45 }, { suffix: 'XLR', description: '', selling_price: 52 }] as Product['variants'] }),
  product('RN150', 'Δαχτυλίδι', { image_url: '/logo.png' }), product('BR220', 'Βραχιόλι'), product('DA050', 'Σκουλαρίκια'), product('PN100', 'Μενταγιόν', { variants: [{ suffix: '', description: 'Λουστρέ' }] as Product['variants'] }), product('PN200', 'Μενταγιόν', { variants: [{ suffix: 'P', description: 'Πατίνα' }] as Product['variants'] }), product('PN300', 'Μενταγιόν', { variants: [{ suffix: 'P', description: 'Πατίνα' }, { suffix: 'X', description: 'Επίχρυσο' }] as Product['variants'] }), product('ST900', 'Εξάρτημα', { is_component: true })];

const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, enabled: false } } });
const auth = { user: { id: 'u1' }, profile: { id: 'u1', role: 'admin', full_name: 'Δοκιμαστικός χρήστης' }, signOut: () => undefined } as any;
createRoot(document.getElementById('root')!).render(
  <React.StrictMode><QueryClientProvider client={client}><AuthContext.Provider value={auth}><UIProvider>
    <MobileOrderBuilder onBack={() => undefined} initialOrder={null} products={products} />
    <ProductPhotoViewer />
  </UIProvider></AuthContext.Provider></QueryClientProvider></React.StrictMode>,
);
