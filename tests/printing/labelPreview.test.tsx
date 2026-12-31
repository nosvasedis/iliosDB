// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const thermal = vi.hoisted(() => vi.fn());
vi.mock('../../features/printing/thermal', async importOriginal => ({ ...await importOriginal<object>(), thermalLabel: thermal }));
import LabelPreview from '../../components/printing/LabelPreview';
import { INITIAL_SETTINGS } from '../../constants';
import type { Product } from '../../types';

const product = { sku: 'DA001', selling_price: 32.8 } as Product;
const picture = () => screen.getByRole('img').querySelector('image')!;
const place = () => ['x', 'width', 'height'].map(name => Number(picture().getAttribute(name)));

beforeEach(() => {
  thermal.mockImplementation((item: { format: string }) => ({ canvas: item.format === 'retail'
    ? { width: 576, height: 80, toDataURL: () => 'data:retail' } : { width: 240, height: 120, toDataURL: () => 'data:wholesale' } }));
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('label preview', () => {
  it('shows the dots sent to the SATO at their real size on the 30 x 15 mm label', () => {
    render(<LabelPreview format="standard" product={product} settings={INITIAL_SETTINGS} showPrice codifiedPrice />);
    expect(picture().getAttribute('href')).toBe('data:wholesale');
    expect(place()).toEqual([0.5, 30, 15]);
    expect(screen.getByRole('img').getAttribute('aria-label')).toContain('DA001 · ILIOS · 132809 · 925°');
  });

  it('follows the retail roll of the settings, unless one is given', () => {
    const { rerender } = render(<LabelPreview format="retail" product={product} settings={INITIAL_SETTINGS} />);
    expect(thermal.mock.lastCall![2]).toBe(2);
    const second = place();
    expect(second.slice(1)).toEqual([72, 10]);
    rerender(<LabelPreview format="retail" product={product} settings={{ ...INITIAL_SETTINGS, retail_label_roll: 1 }} />);
    expect(thermal.mock.lastCall![2]).toBe(1);
    expect(place()[0]).not.toBe(second[0]);
    rerender(<LabelPreview format="retail" product={product} roll={2} />);
    expect(thermal.mock.lastCall![2]).toBe(2);
  });

  it('says why a label cannot be printed instead of showing an empty one', () => {
    thermal.mockImplementation(() => { throw Error('Πολύ μεγάλο κείμενο για την ετικέτα'); });
    render(<LabelPreview format="retail" product={product} />);
    expect(screen.getByRole('alert').textContent).toContain('Πολύ μεγάλο κείμενο');
  });
});
