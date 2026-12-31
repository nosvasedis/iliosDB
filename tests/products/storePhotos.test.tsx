// @vitest-environment jsdom
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import CatalogProductCard from '../../components/catalog/CatalogProductCard';
import { getStoreCatalogIndex, selectStoreCatalog } from '../../components/employee/storeCatalog';
import { mapProductsWithRelations } from '../../features/products/mappers';
import { Gender, PlatingType, ProductionType } from '../../types';

const products = mapProductsWithRelations([{
    sku: 'BDA002', prefix: 'BD', category: 'Δαχτυλίδι', gender: Gender.Women,
    image_url: 'https://legacy-bucket.r2.dev/BDA002.jpg', weight_g: 1,
    plating_type: PlatingType.None, production_type: ProductionType.InHouse,
}], {}, { publicImageBaseUrl: 'https://ilios-image-handler.iliosdb.workers.dev', centralWarehouseId: '', showroomWarehouseId: '' });

afterEach(cleanup);

describe('redesigned store photo wiring', () => {
    it('preserves the mapped image through catalog indexing and filtering into the card', () => {
        const filtered = selectStoreCatalog(getStoreCatalogIndex(products, []), {
            search: 'BDA002', group: 'All', gender: 'All', stones: 'all', plating: 'all', onlyInStock: false, sortBy: 'sku',
        }, [], 3);
        const html = renderToStaticMarkup(<CatalogProductCard product={filtered[0]} density="compact" priority onOpen={() => {}} />);
        expect(html).toContain('src="https://ilios-image-handler.iliosdb.workers.dev/BDA002.jpg"');
        expect(html).toContain('loading="eager"');
    });

    it('does not keep a failed-image placeholder when the product photo changes', () => {
        const view = render(<CatalogProductCard product={products[0]} density="regular" onOpen={() => {}} />);
        fireEvent.error(view.container.querySelector('img')!);
        expect(view.container.querySelectorAll('img')).toHaveLength(0);
        const updated = { ...products[0], image_url: 'https://ilios-image-handler.iliosdb.workers.dev/BDA002-new.webp' };
        view.rerender(<CatalogProductCard product={updated} density="regular" onOpen={() => {}} />);
        expect(view.container.querySelector('img')!.getAttribute('src')).toBe(updated.image_url);
    });

    it('opens the product on a tap, on the variant in view, and ignores a variant swipe', () => {
        const product = { ...products[0], variants: [{ suffix: 'X' }, { suffix: 'P' }] };
        const onOpen = vi.fn();
        const view = render(<CatalogProductCard product={product} density="regular" onOpen={onOpen} />);
        const photo = view.getByRole('button', { name: 'Λεπτομέρειες BDA002' });
        fireEvent.touchStart(photo, { touches: [{ clientX: 80, clientY: 40 }] });
        fireEvent.touchMove(photo, { touches: [{ clientX: 30, clientY: 40 }] });
        fireEvent.touchEnd(photo);
        fireEvent.click(photo);
        expect(onOpen).not.toHaveBeenCalled();

        fireEvent.touchStart(photo, { touches: [{ clientX: 30, clientY: 40 }] });
        fireEvent.touchEnd(photo);
        fireEvent.click(photo);
        expect(onOpen).toHaveBeenCalledWith(product, 1);
    });

    it('zooms from its own button without opening the product, and only when there is a photo', () => {
        const product = products[0];
        const onOpen = vi.fn();
        const onZoomPhoto = vi.fn();
        const view = render(<CatalogProductCard product={product} density="regular" onOpen={onOpen} onZoomPhoto={onZoomPhoto} />);
        fireEvent.click(view.getByRole('button', { name: 'Μεγέθυνση φωτογραφίας BDA002' }));
        expect(onZoomPhoto).toHaveBeenCalledWith({ imageUrl: product.image_url, sku: product.sku });
        expect(onOpen).not.toHaveBeenCalled();
        fireEvent.error(view.getByRole('img', { name: 'BDA002' }));
        expect(view.queryByRole('button', { name: 'Μεγέθυνση φωτογραφίας BDA002' })).toBeNull();
    });

    it('changes variant and price from the dots', () => {
        const product = { ...products[0], variants: [{ suffix: 'P', selling_price: 10 }, { suffix: 'X', selling_price: 14 }] };
        const view = render(<CatalogProductCard product={product} density="regular" onOpen={() => {}} priceMultiplier={3} />);
        expect(view.container.textContent).toContain('30,00');
        fireEvent.click(view.getByRole('button', { name: 'Επίχρυσο' }));
        expect(view.container.textContent).toContain('42,00');
    });
});
