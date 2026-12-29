import type { GlobalSettings, Material, Product } from '../types';
import { getSuggestedWholesalePriceForProduct } from './pricingEngine';

/**
 * Wholesale price of one offer line at the offer's own silver price.
 * An empty suffix is a real (λουστρέ) variant; only a missing suffix means the master product.
 */
export function getOfferItemPrice(
    product: Product,
    variantSuffix: string | null | undefined,
    offerSilverPrice: number,
    settings: GlobalSettings,
    materials: Material[],
    products: Product[],
): number {
    return getSuggestedWholesalePriceForProduct(product, variantSuffix ?? null, { ...settings, silver_price_gram: offerSilverPrice }, materials, products);
}
