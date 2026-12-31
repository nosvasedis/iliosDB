import { describe, expect, it, vi } from 'vitest';
import { retailBitmap, routeLabels, thermalLabel } from '../../features/printing/thermal';
import { buildLabelText, retailSkuRows } from '../../features/printing/labelText';
import type { PrintLabelItem } from '../../features/printing/printTypes';
import type { Product } from '../../types';

const item: PrintLabelItem = { product: {sku:'SK245X'} as Product, quantity: 3 };
const retail = {...item,format:'retail' as const};

describe('USB labels', () => {
    it.each([
        ['SK245X', ['SK245', 'X']],
        ['DA752SDLE', ['DA752S', 'DLE']],
        ['BR001MSHMG', ['BR001MS', 'HMG']],
        ['RN045TG', ['RN045', 'TG']],
        ['SK245XAL', ['SK245', 'XAL']],
        ['SK245PAX', ['SK245', 'PAX']],
        ['SK245XCOMG', ['SK245', 'XCOMG']],
        ['BR001MS', ['BR001MS']],
        ['Custom name', ['Custom name']],
    ] as const)('wraps %s without splitting the stone or changing the QR source', (displaySku, rows) => {
        const label = buildLabelText({...retail, overrides:{displaySku}});
        expect(retailSkuRows(label)).toEqual(rows);
        expect(label.sourceSku).toBe('SK245X');
    });
    it('never sends mixed formats, simple labels or empty jobs to a thermal printer', () => {
        expect(routeLabels([retail])).toBe('tsc');
        expect(routeLabels([item, {...item, format:'standard'}])).toBe('sato');
        expect(routeLabels([item,retail])).toBeUndefined();
        expect(routeLabels([{...item,format:'simple'}])).toBeUndefined();
        expect(routeLabels([])).toBeUndefined();
    });

    it('packs exactly one bit per dot and keeps the retail tail and fold clear', () => {
        const rects: number[][] = [], lines: number[][] = [];
        const ctx = {
            translate: vi.fn(),
            fillRect: (...args:number[]) => rects.push(args),
            fillText: (_:string,...args:number[]) => lines.push(args),
            measureText: () => ({width:40, actualBoundingBoxAscent:10}),
            getImageData: (_x:number,_y:number,w:number,h:number) => ({data:new Uint8ClampedArray(w*h*4).fill(255)}),
            putImageData: vi.fn(),
        };
        vi.stubGlobal('document',{createElement:()=>({getContext:()=>ctx})});
        try {
            const result = thermalLabel({...retail,labelOverrides:{price:'39 €',stone:'Ζιργκόν'}});
            expect(ctx.translate).not.toHaveBeenCalled();
            expect(result.count).toBe(3);
            expect(atob(result.bits)).toHaveLength(5760);
            expect(rects.length).toBeGreaterThan(10);
            expect(lines).toEqual([[511,18,126],[511,57,126]]);
            const left = rects.slice(1);
            const qr = left.filter(([x]) => x < 360);
            const sun = left.filter(([x]) => x >= 360);
            expect(sun).toHaveLength(641);
            for (const [x,y,w,h] of sun) {
                expect(w === 1 && h === 1 && x < 425 && y >= 8 && y < 72).toBe(true);
            }
            expect(Math.min(...qr.map(([x]) => x))).toBe(288);
            expect(Math.max(...qr.map(([x,,w]) => x+w))).toBe(350);
            expect(Math.min(...qr.map(([,y]) => y))).toBe(9);
            expect(Math.max(...qr.map(([,y,,h]) => y+h))).toBe(71);
            // Every black run gives up one dot to the ink spread: 7 modules of a finder are 20 dots, not 21.
            const topRow = qr.filter(([,y]) => y === 9);
            expect(topRow.slice(0,7).reduce((sum,[,,w]) => sum+w, 0)).toBe(20);
            rects.length = lines.length = 0;
            retailBitmap(buildLabelText(retail), true);
            expect(rects.slice(1)).toEqual(left.map(([x,y,w,h]) => [x+25,y,w,h]));
            expect(lines).toEqual([[536,18,126],[536,57,126]]);
            const drawHidden = vi.spyOn(ctx, 'fillText');
            thermalLabel({...retail, labelOverrides:{price:'39 €',stone:'Ζιργκόν'}});
            expect(drawHidden.mock.calls.map(([value]) => value)).toEqual(['SK245X','ILIOS KOSMIMA']);
            drawHidden.mockRestore();
            for (const [sku, suffix, selling_price, price] of [
                ['RN193', 'AX', 60.9, '160909'],
                ['RN034', 'PTY', 47.7, '147709'],
            ] as const) {
                const draw = vi.spyOn(ctx, 'fillText');
                draw.mockClear();
                thermalLabel({...retail, product:{sku, selling_price} as Product,
                    variant:{suffix} as NonNullable<PrintLabelItem['variant']>, showPrice:true, codifiedPrice:true});
                expect(draw.mock.calls.map(([value]) => value)).toEqual([sku+suffix,price]);
                draw.mockRestore();
            }
            expect(atob(thermalLabel(item).bits)).toHaveLength(3600);
            expect(ctx.translate).toHaveBeenLastCalledWith(0, 4);
        } finally { vi.unstubAllGlobals(); }
    });
});
