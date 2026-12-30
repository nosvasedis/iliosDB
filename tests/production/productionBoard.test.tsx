// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import ProductionBoard, { type ProductionLane } from '../../components/production/ProductionBoard';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const lane = (key: string, label: string, ids: string[], late = 0): ProductionLane => {
  const batches = ids.map((id) => ({ id, sku: id })) as any[];
  return { key, stage: key as any, label, icon: null, bar: '', tint: '', batches, grouped: batches.length ? { Unknown: { Χωρίς: batches } } : {}, late, renderBatch: (batch) => <p>{batch.sku}</p> };
};

const setup = (moving: string[] = []) => {
  const onDrop = vi.fn();
  render(<ProductionBoard
    lanes={[lane('Waxing', 'Διαλογή', ['A1', 'A2'], 1), lane('Casting', 'Χυτήριο', []), lane('Ready', 'Έτοιμα', ['B1'])]}
    groupMode="gender" sortOrder="alpha" genderConfig={{ Unknown: { label: 'Άλλα', style: '' } }} multiSelectIds={new Set()} movingBatchIds={new Set(moving)}
    onToggleGroupSelect={vi.fn()} onOpenList={vi.fn()} onDrop={onDrop} emptyBoard={<p>άδειο</p>}
  />);
  return { onDrop };
};

it('gives columns only to stages with work, while the flow keeps every stage', () => {
  setup();
  expect(screen.getAllByRole('region').map((column) => column.getAttribute('aria-label'))).toEqual(['Διαλογή', 'Έτοιμα']);
  expect((screen.getByRole('button', { name: 'Χυτήριο: 0' }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByRole('button', { name: 'Διαλογή: 2, 1 σε καθυστέρηση' })).toBeTruthy();
});

it('shows one stage on click and all of them on the second click', () => {
  setup();
  const ready = screen.getByRole('button', { name: 'Έτοιμα: 1' });
  fireEvent.click(ready);
  expect(screen.queryByText('A1')).toBeNull();
  expect(screen.getByText('B1')).toBeTruthy();
  fireEvent.click(ready);
  expect(screen.getByText('A1')).toBeTruthy();
});

/** jsdom has no layout: three stages, 300px wide, with the flow (0–60) above the columns (100–600). */
const layOut = () => {
  const lanes = ['Διαλογή', 'Χυτήριο', 'Έτοιμα'];
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const box = (x: number, y: number, w: number, h: number) => ({ x, y, left: x, top: y, width: w, height: h, right: x + w, bottom: y + h, toJSON: () => ({}) }) as DOMRect;
    const at = lanes.findIndex((label) => this.querySelector(':scope > button')?.getAttribute('aria-label')?.startsWith(label));
    if (at >= 0) return box(at * 300, 0, 300, 60);
    if (this.matches('section[aria-label]')) return box(lanes.indexOf(this.getAttribute('aria-label')!) * 300, 100, 300, 500);
    if (this.querySelector('[aria-label="Ροή παραγωγής"]')) return box(0, 0, 900, 600);
    return box(20, 200, 200, 80);
  });
};
const drag = async (sku: string, to: { clientX: number; clientY: number }) => {
  const wait = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 60)));
  fireEvent.mouseDown(screen.getByText(sku), { button: 0, clientX: 50, clientY: 220 });
  fireEvent.mouseMove(document, { clientX: 70, clientY: 220 });
  await wait();
  fireEvent.mouseMove(document, to);
  await wait();
  fireEvent.mouseUp(document, to);
  await wait();
};

it('accepts a card dropped on an empty stage of the flow', async () => {
  layOut();
  const { onDrop } = setup();
  await drag('A1', { clientX: 450, clientY: 30 });
  expect(onDrop).toHaveBeenCalledTimes(1);
  expect(onDrop.mock.calls[0][0].key).toBe('Casting');
  expect(onDrop.mock.calls[0][1]).toBe('A1');
});

it('accepts a card dropped on the column of another stage', async () => {
  layOut();
  const { onDrop } = setup();
  await drag('A1', { clientX: 700, clientY: 400 });
  expect(onDrop.mock.calls.map(([lane, id]) => [lane.key, id])).toEqual([['Ready', 'A1']]);
});

it('moves nothing when the card stays in its stage, leaves the board or is already moving', async () => {
  layOut();
  const { onDrop } = setup(['A2']);
  await drag('A1', { clientX: 100, clientY: 400 });
  await drag('A1', { clientX: 1200, clientY: 400 });
  await drag('A2', { clientX: 700, clientY: 400 });
  expect(onDrop).not.toHaveBeenCalled();
});
