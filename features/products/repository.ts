import { withProtectedWrites } from '../../lib/appUpdates';
import { api, supabase, uploadProductImage, deleteProduct as deleteProductApi } from '../../lib/supabase';
import { isInspectionModeActive } from '../../lib/inspectionMode';
import { Mold, ProductMold, ProductVariant, ProductionType, RecipeItem } from '../../types';

export const productsRepository = withProtectedWrites({
  getProducts: async () => {
    const products = await api.getProducts();
    if (isInspectionModeActive()) return products;
    void import('../erpCatalog')
      .then(({ persistErpProductsAfterFullFetch }) => persistErpProductsAfterFullFetch(products))
      .catch((error) => console.warn('ERP catalogue snapshot persist failed:', error));
    return products;
  },
  saveProduct: (product: Record<string, unknown>) => api.saveProduct(product),
  updateProductImage: (sku: string, imageUrl: string | null) => api.updateProductImage(sku, imageUrl),
  saveProductVariant: (input: {
    product_sku: string;
    suffix: string;
    description?: string;
    stock_qty?: number;
    active_price?: number | null;
    selling_price?: number | null;
    selling_price_manual_override?: boolean;
  }) => api.saveProductVariant(input),
  getProductVariants: (sku: string) => api.getProductVariants(sku),
  deleteProductVariant: (sku: string, suffix: string) => api.deleteProductVariant(sku, suffix),
  deleteProductVariants: (sku: string) => api.deleteProductVariants(sku),
  deleteProductRecipes: (sku: string) => api.deleteProductRecipes(sku),
  deleteProductMolds: (sku: string) => api.deleteProductMolds(sku),
  insertRecipe: (input: {
    parent_sku: string;
    type: 'raw' | 'component';
    material_id?: string | null;
    component_sku?: string | null;
    quantity: number;
  }) => api.insertRecipe(input),
  insertProductMold: (input: { product_sku: string; mold_code: string; quantity: number }) =>
    api.insertProductMold(input),
  renameProduct: (oldSku: string, newSku: string) => api.renameProduct(oldSku, newSku),
  saveProductLinkGroup: (groupId: string | null, skus: string[]) => api.saveProductLinkGroup(groupId, skus),
  deleteProductLinkGroup: (groupId: string) => api.deleteProductLinkGroup(groupId),
  deleteProduct: (sku: string, imageUrl?: string | null) => deleteProductApi(sku, imageUrl),
});

export interface ProductStockSnapshot {
  stock_qty: number;
  sample_qty: number;
  image_url: string | null;
}

export async function getExistingProductSnapshot(sku: string): Promise<ProductStockSnapshot | null> {
  try {
    const { data } = await supabase
      .from('products')
      .select('stock_qty, sample_qty, image_url')
      .eq('sku', sku)
      .single();

    if (!data) return null;

    return {
      stock_qty: data.stock_qty || 0,
      sample_qty: data.sample_qty || 0,
      image_url: data.image_url || null,
    };
  } catch {
    return null;
  }
}

export async function uploadProductImageForSku(file: Blob, sku: string): Promise<string | null> {
  return uploadProductImage(file, sku);
}

export async function createMoldEntry(mold: Mold): Promise<void> {
  const { error } = await supabase.from('molds').insert(mold);
  if (error) throw error;
}

export interface SaveProductGraphInput {
  finalMasterSku: string;
  productData: Record<string, unknown>;
  finalVariants: ProductVariant[];
  productionType: ProductionType;
  recipe: RecipeItem[];
  selectedMolds: ProductMold[];
  isSTX: boolean;
}

export async function saveProductGraph(input: SaveProductGraphInput): Promise<{ anyPartQueued: boolean }> {
  const existingVariants = await productsRepository.getProductVariants(input.finalMasterSku);
  const existingVariantMap = new Map(existingVariants.map((variant) => [variant.suffix, variant]));
  const finalVariantSuffixes = new Set(input.finalVariants.map((variant) => variant.suffix));

  const { queued: prodQueued } = await productsRepository.saveProduct(input.productData);
  let anyPartQueued = prodQueued;

  // Upsert first, then delete removed suffixes. This avoids a destructive window where
  // a transient DB/network failure after DELETE makes every variant disappear on reload.
  if (input.finalVariants.length > 0) {
    for (const variant of input.finalVariants) {
      const existing = existingVariantMap.get(variant.suffix);
      const { queued } = await productsRepository.saveProductVariant({
        product_sku: input.finalMasterSku,
        suffix: variant.suffix,
        description: variant.description,
        stock_qty: variant.stock_qty ?? existing?.stock_qty ?? 0,
        active_price: variant.active_price,
        selling_price: input.isSTX ? 0 : variant.selling_price,
        selling_price_manual_override: input.isSTX ? false : !!variant.selling_price_manual_override,
      });
      if (queued) anyPartQueued = true;
    }
  }
  for (const existing of existingVariants) {
    if (finalVariantSuffixes.has(existing.suffix)) continue;
    const { queued } = await productsRepository.deleteProductVariant(input.finalMasterSku, existing.suffix);
    if (queued) anyPartQueued = true;
  }

  await productsRepository.deleteProductRecipes(input.finalMasterSku);
  if (input.productionType === ProductionType.InHouse && input.recipe.length > 0) {
    for (const recipeItem of input.recipe) {
      const { queued } = await productsRepository.insertRecipe({
        parent_sku: input.finalMasterSku,
        type: recipeItem.type,
        material_id: recipeItem.type === 'raw' ? recipeItem.id : null,
        component_sku: recipeItem.type === 'component' ? recipeItem.sku : null,
        quantity: recipeItem.quantity,
      });
      if (queued) anyPartQueued = true;
    }
  }

  await productsRepository.deleteProductMolds(input.finalMasterSku);
  if (input.productionType === ProductionType.InHouse && input.selectedMolds.length > 0) {
    for (const mold of input.selectedMolds) {
      const { queued } = await productsRepository.insertProductMold({
        product_sku: input.finalMasterSku,
        mold_code: mold.code,
        quantity: mold.quantity,
      });
      if (queued) anyPartQueued = true;
    }
  }

  return { anyPartQueued };
}
