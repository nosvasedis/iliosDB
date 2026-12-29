import { describe, expect, it, vi } from 'vitest';
import { routeLabels, thermalLabel } from '../../features/printing/thermal';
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
            measureText: () => ({width:40}),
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
            expect(lines.map(([x,y]) => [x,y])).toEqual([[376,35],[376,62],[504,29],[504,49],[504,69]]);
            for (const [x,y,w,h] of rects.slice(1)) {
                expect(x).toBeGreaterThanOrEqual(273);
                expect(x+w).toBeLessThanOrEqual(337);
                expect(y).toBeGreaterThanOrEqual(16);
                expect(y+h).toBeLessThanOrEqual(79);
            }
            for (const [x,,w] of lines) {
                expect(x-w/2).toBeGreaterThanOrEqual(342);
                expect(x+w/2 <= 410 || x-w/2 >= 448).toBe(true);
                expect(x+w/2).toBeLessThanOrEqual(72*8);
            }
            for (const [sku, suffix, selling_price, price] of [
                ['RN193', 'AX', 60.9, '160909'],
                ['RN034', 'PTY', 47.7, '147709'],
            ] as const) {
                const draw = vi.spyOn(ctx, 'fillText');
                draw.mockClear();
                thermalLabel({...retail, product:{sku, selling_price} as Product,
                    variant:{suffix} as NonNullable<PrintLabelItem['variant']>, showPrice:true, codifiedPrice:true});
                expect(draw).toHaveBeenCalledWith(sku, 376, 35, 68);
                expect(draw).toHaveBeenCalledWith(suffix, 376, 62, 68);
                expect(draw).toHaveBeenCalledWith(price, 504, expect.any(Number), 112);
                draw.mockRestore();
            }
            expect(atob(thermalLabel(item).bits)).toHaveLength(3600);
            expect(ctx.translate).toHaveBeenLastCalledWith(0, 4);
        } finally { vi.unstubAllGlobals(); }
    });
});
