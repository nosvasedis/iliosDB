// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ProductPhoto, { ProductPhotoViewer } from '../../components/products/ProductPhoto';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';

const viewer = () => screen.queryByRole('dialog');
const Window = ({ onClose, children }: { onClose: () => void; children: React.ReactNode }) => { useEscapeToClose(onClose); return <>{children}</>; };

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});
afterEach(async () => {
  if (viewer()) await act(async () => { fireEvent.keyDown(viewer()!, { key: 'Escape' }); });
  cleanup();
});

describe('ProductPhoto', () => {
  it('opens the viewer and leaves the row around it alone', async () => {
    const pickRow = vi.fn();
    render(<><button type="button" onClick={pickRow}><ProductPhoto src="a.jpg" sku="RN045" label="Δαχτυλίδι" /></button><ProductPhotoViewer /></>);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Μεγέθυνση φωτογραφίας RN045' })); });
    expect(viewer()?.textContent).toContain('RN045');
    expect(viewer()?.textContent).toContain('Δαχτυλίδι');
    expect(pickRow).not.toHaveBeenCalled();
  });

  it('opens from the keyboard, and from the corner only on a tile with its own action', async () => {
    const pick = vi.fn();
    render(<><div onClick={pick}><ProductPhoto corner src="a.jpg" sku="RN045" alt="tile" /></div><ProductPhotoViewer /></>);
    fireEvent.click(screen.getByAltText('tile'));
    expect(pick).toHaveBeenCalledTimes(1);
    expect(viewer()).toBeNull();
    await act(async () => { fireEvent.keyDown(screen.getByRole('button', { name: /RN045/ }), { key: 'Enter' }); });
    expect(viewer()).not.toBeNull();
  });

  it('Escape puts away the photo and keeps the window it was opened from', async () => {
    const closeWindow = vi.fn();
    render(<><Window onClose={closeWindow}><ProductPhoto src="a.jpg" sku="RN045" /></Window><ProductPhotoViewer /></>);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /RN045/ })); });
    await act(async () => { fireEvent.keyDown(viewer()!, { key: 'Escape' }); });
    expect(viewer()).toBeNull();
    expect(closeWindow).not.toHaveBeenCalled();
    await act(async () => { fireEvent.keyDown(document.body, { key: 'Escape' }); });
    expect(closeWindow).toHaveBeenCalledTimes(1);
  });
});
