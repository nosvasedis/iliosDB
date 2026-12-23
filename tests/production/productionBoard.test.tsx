// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import ProductionBoard, { type ProductionLane } from '../../components/production/ProductionBoard';

afterEach(cleanup);

const lane = (key: string, label: string, ids: string[], late = 0): ProductionLane => {
  const batches = ids.map((id) => ({ id, sku: id })) as any[];
  return { key, stage: key as any, label, icon: null, bar: '', tint: '', batches, grouped: batches.length ? { Unknown: { Χωρίς: batches } } : {}, late, renderBatch: (batch) => <p>{batch.sku}</p> };
};

const setup = () => {
  const onDrop = vi.fn();
  render(<ProductionBoard
    lanes={[lane('Waxing', 'Διαλογή', ['A1', 'A2'], 1), lane('Casting', 'Χυτήριο', []), lane('Ready', 'Έτοιμα', ['B1'])]}
    groupMode="gender" sortOrder="alpha" genderConfig={{ Unknown: { label: 'Άλλα', style: '' } }} multiSelectIds={new Set()} movingBatchIds={new Set()}
    dragging={false} onToggleGroupSelect={vi.fn()} onOpenList={vi.fn()} onDrop={onDrop} onDragEnd={vi.fn()} emptyBoard={<p>άδειο</p>}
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

it('accepts a card dropped on an empty stage of the flow', () => {
  const { onDrop } = setup();
  const target = screen.getByRole('button', { name: 'Χυτήριο: 0' }).parentElement!;
  fireEvent.dragOver(target, { dataTransfer: { dropEffect: '' } });
  fireEvent.drop(target);
  expect(onDrop).toHaveBeenCalledTimes(1);
  expect(onDrop.mock.calls[0][0].key).toBe('Casting');
});
