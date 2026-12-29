import QRCode from 'qrcode';
import { buildLabelText, composeStandardLabelPriceLine, retailSkuRows } from './labelText';
import type { PricingSettings } from '../../utils/pricingRules';
import { transliterateForBarcode } from '../../utils/pricingEngine';
import { getSizingInfo } from '../../utils/sizing';
import type { PrintLabelItem } from './printTypes';

export type ThermalModel = 'sato' | 'tsc';
export const printerNames = { sato: 'SATO CX400', tsc: 'TSC TTP-244' };

export function routeLabels(items: PrintLabelItem[]): ThermalModel | undefined {
    if (!items.length || items.some(i => i.format === 'simple')) return;
    if (items.every(i => i.format === 'retail')) return 'tsc';
    if (items.every(i => i.format !== 'retail')) return 'sato';
}

// The TSC's 72 mm page is offset on the 78 mm stock. The printed samples put
// the end of the tail near dot 264 and the fold near 430, not at page x=456.
// These coordinates are driver dots (8/mm), not CSS or stock coordinates.
// Reserve 20 dots before the fold even for a full-width master or finish.
const TSC = { qrLeft: 273, qrTop: 16, skuCenter: 376, skuWidth: 68, detailsCenter: 504 };
export function thermalLabel(item: PrintLabelItem, settings?: PricingSettings) {
    const t = buildLabelText({ ...item, settings, overrides: item.labelOverrides });
    const retail = item.format === 'retail';
    const canvas = document.createElement('canvas');
    canvas.width = retail ? 576 : 240;
    canvas.height = retail ? 80 : 120;
    const c = canvas.getContext('2d')!;
    c.fillStyle = 'white';
    c.fillRect(0, 0, canvas.width, canvas.height);
    c.fillStyle = 'black';
    // Measured feed correction in printer dots (8 dots/mm).
    if (!retail) c.translate(0, 4);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    function line(value: string, x: number, y: number, width: number, size: number, heavy = false) {
        if (!value) return;
        c.font = heavy ? '900 ' + size + 'px "Arial Black", Arial, sans-serif' : 'bold ' + size + 'px Arial, sans-serif';
        if (c.measureText(value).width > width * size / 9) throw Error('Πολύ μεγάλο κείμενο για την ετικέτα · ' + value);
        c.fillText(value, x, y, width);
    }
    function qr(x: number, y: number, space: number) {
        const { modules } = QRCode.create(transliterateForBarcode(t.sourceSku), { errorCorrectionLevel: 'H' });
        const step = Math.floor(space / modules.size);
        if (step < 2) throw Error('Ο κωδικός είναι πολύ μεγάλος για ευανάγνωστο QR.');
        const offset = Math.floor((space - step * modules.size) / 2);
        modules.data.forEach((v, i) => {
            if (v) c.fillRect(x + offset + i % modules.size * step, y + offset + Math.floor(i / modules.size) * step, step, step);
        });
    }
    if (retail) {
        qr(TSC.qrLeft, TSC.qrTop, 64);
        const rows = retailSkuRows(t);
        rows.forEach((value, i) => {
            line(value, TSC.skuCenter, rows.length === 1 ? 48 : i ? 62 : 35, TSC.skuWidth, i ? 22 : 24, true);
        });
        const lines = [t.stone, t.brand, t.price, t.size].filter(Boolean);
        const pitch = Math.min(20, 60 / lines.length);
        lines.forEach((s, i) => line(s, TSC.detailsCenter, 49 + (i - (lines.length - 1) / 2) * pitch, 112, Math.min(18, pitch - 1)));
    } else {
        line(t.displaySku, 120, 12, 226, 20);
        qr(88, 23, 64);
        line(t.stone, 120, 92, 228, 12);
        c.fillRect(6, 100, 228, 1);
        line(t.brand, 30, 108, 48, 13);
        line(composeStandardLabelPriceLine(t.price, t.size, getSizingInfo(item.product)?.type), 120, 108, 124, 14);
        line(t.metal, 210, 108, 46, 13);
    }
    const pixels = c.getImageData(0, 0, canvas.width, canvas.height);
    const packed = new Uint8Array(pixels.data.length / 32);
    for (let i = 0; i < pixels.data.length / 4; i++) {
        const ink = pixels.data[i * 4] < 155;
        if (ink) packed[i >> 3] |= 128 >> (i % 8);
        pixels.data.fill(ink ? 0 : 255, i * 4, i * 4 + 3);
    }
    c.putImageData(pixels, 0, 0);
    return { canvas, bits: btoa(String.fromCharCode(...packed)), count: item.quantity };
}
