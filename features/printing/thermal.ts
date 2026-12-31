import QRCode from 'qrcode';
import { buildLabelText, composeStandardLabelPriceLine } from './labelText';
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

// Printer glyph traced from περιγραμμα ηλιου (2).png on the 203 dpi grid.
// Single-dot strokes with simplified short rays keep the spiral open on ribbon.
const SUN_ROWS = [
    '........#...........#........',
    '.........#..........#........',
    '..........#........#.#.......',
    '.........#.#......#..#.......',
    '..........#.#....#..#........',
    '..........#.#..#.#..#........',
    '..........#..#..#..#.........',
    '........#..#....#..#.#.......',
    '.........#...###..#.#.......#',
    '...###....###...##.....#####.',
    '###...####........#..##...#..',
    '...##.....#..###..#....###...',
    '.....#####..#...#..####......',
    '..........#.#..#..#..........',
    '........#.#..##...#.#........',
    '.......#...#.....#...#.......',
    '............#####.....#......',
    '........##........##.........',
    '.......#..#..#..#...###......',
    '......#..#...#..#.#....#.....',
    '.....#.##..#.#..#..#....#....',
    '....#.....#..#..#...#....#...',
    '.............#.#.............',
    '.............#.#.............',
    '..............#..............',
    '..............#..............',
];

// Five dots higher on both panes after checking the printed stock.
const RETAIL_RAISE = 5;

// The driver exposes 72 mm of the 78 mm stock. Use calibrated coordinates
// on USB, and physical pane centres without the feed correction on screen.
export function retailBitmap(t: ReturnType<typeof buildLabelText>, preview = false) {
    const canvas = document.createElement('canvas');
    canvas.width = preview ? 624 : 576;
    canvas.height = 80;
    const c = canvas.getContext('2d')!;
    c.fillStyle = 'white';
    c.fillRect(0, 0, canvas.width, canvas.height);
    c.fillStyle = 'black';
    const left = preview ? 372 : 347;
    const right = preview ? 540 : 504;
    const feed = (preview ? 0 : 1) - RETAIL_RAISE;
    // Raise just the QR by two printer dots (0.25 mm) after the paper test.
    drawQr(c, t.sourceSku, left - 31, (preview ? 10 : 14) - RETAIL_RAISE, 63);
    c.textAlign = 'center';
    c.textBaseline = 'alphabetic';
    function text(value: string, top: number, width: number, size: number, spacing: number) {
        if (!value) return;
        c.font = 'bold ' + size + 'px Arial, sans-serif';
        c.letterSpacing = spacing + 'px';
        const metrics = c.measureText(value);
        if (metrics.width > width * size / 9) throw Error('Πολύ μεγάλο κείμενο για την ετικέτα · ' + value);
        c.fillText(value, right, top + feed + Math.round(metrics.actualBoundingBoxAscent), width);
    }
    text(t.displaySku, 12, 133, 28, 0);
    SUN_ROWS.forEach((row, y) => {
        for (let x = 0; x < row.length; x++) {
            if (row[x] === '#') c.fillRect(right - 14 + x, 35 + feed + y, 1, 1);
        }
    });
    text(t.price || 'ILIOS KOSMIMA', 63, 130, t.price ? 17 : 15, t.price ? 1 : 0.9);
    return canvas;
}

function drawQr(c: CanvasRenderingContext2D, sourceSku: string, x: number, y: number, space: number) {
    const { modules } = QRCode.create(transliterateForBarcode(sourceSku), { errorCorrectionLevel: 'H' });
    const step = Math.floor(space / modules.size);
    if (step < 2) throw Error('Ο κωδικός είναι πολύ μεγάλος για ευανάγνωστο QR.');
    const offset = Math.floor((space - step * modules.size) / 2);
    modules.data.forEach((v, i) => {
        if (v) c.fillRect(x + offset + i % modules.size * step, y + offset + Math.floor(i / modules.size) * step, step, step);
    });
}

export function thermalLabel(item: PrintLabelItem, settings?: PricingSettings) {
    const t = buildLabelText({ ...item, settings, overrides: item.labelOverrides });
    const retail = item.format === 'retail';
    const canvas = retail ? retailBitmap(t) : document.createElement('canvas');
    if (!retail) {
        canvas.width = 240;
        canvas.height = 120;
        drawStandard(canvas.getContext('2d')!, t, item);
    }
    const c = canvas.getContext('2d')!;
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

function drawStandard(c: CanvasRenderingContext2D, t: ReturnType<typeof buildLabelText>, item: PrintLabelItem) {
    c.fillStyle = 'white';
    c.fillRect(0, 0, 240, 120);
    c.fillStyle = 'black';
    // Measured feed correction in printer dots (8 dots/mm).
    c.translate(0, 4);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    function line(value: string, x: number, y: number, width: number, size: number, heavy = false) {
        if (!value) return;
        c.font = heavy ? '900 ' + size + 'px "Arial Black", Arial, sans-serif' : 'bold ' + size + 'px Arial, sans-serif';
        if (c.measureText(value).width > width * size / 9) throw Error('Πολύ μεγάλο κείμενο για την ετικέτα · ' + value);
        c.fillText(value, x, y, width);
    }
    line(t.displaySku, 120, 12, 226, 20);
    drawQr(c, t.sourceSku, 88, 23, 64);
    line(t.stone, 120, 92, 228, 12);
    c.fillRect(6, 100, 228, 1);
    line(t.brand, 30, 108, 48, 13);
    line(composeStandardLabelPriceLine(t.price, t.size, getSizingInfo(item.product)?.type), 120, 108, 124, 14);
    line(t.metal, 210, 108, 46, 13);
}
