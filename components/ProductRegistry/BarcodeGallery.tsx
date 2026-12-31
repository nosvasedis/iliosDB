import { priceVisibilityKey } from '../../features/printing/labelPrintSettings';
import React, { useEffect, useMemo, useState } from 'react';
import { Eye, Printer } from 'lucide-react';
import { GlobalSettings, Product, ProductVariant } from '../../types';
import BarcodeView from '../BarcodeView';
import SkuColorizedText from '../SkuColorizedText';
import { Button, IconButton } from '../ui/kit';
import LabelPrintSettingsPanel from '../printing/LabelPrintSettingsPanel';
import LabelPreviewEditModal from '../printing/LabelPreviewEditModal';
import { LabelTextOverrides, PrintLabelItem } from '../../features/printing';
import {
  buildRegistryBarcodePrintItems,
  hasLabelTextOverrides,
  LABEL_PRINT_STORAGE_KEYS,
  LabelPrintFormat,
  readLabelPrintSettings,
  registryBarcodeItemKey,
} from '../../features/printing/labelPrintSettings';
import { LabelPriceTier } from '../../features/printing/labelText';

interface BarcodeGalleryProps {
  product: Product;
  variants: ProductVariant[];
  onPrint: (items: PrintLabelItem[]) => void;
  settings: GlobalSettings;
  activeSuffix?: string | null;
}

const persistLabelSetting = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Preview and tests can run without browser storage.
  }
};

const BarcodeGallery = React.memo(({ product, variants, onPrint, settings, activeSuffix = null }: BarcodeGalleryProps) => {
  const initialSettings = useMemo(() => readLabelPrintSettings(), []);
  const [format, setFormat] = useState<LabelPrintFormat>(initialSettings.format);
  const [showPrice, setShowPrice] = useState(initialSettings.showPrice);
  const [priceTier, setPriceTier] = useState<LabelPriceTier>(initialSettings.priceTier);
  const [codifiedPrice, setCodifiedPrice] = useState(initialSettings.codifiedPrice);
  const [labelOverrideDrafts, setLabelOverrideDrafts] = useState<Record<string, LabelTextOverrides>>({});
  const [editingLabelKey, setEditingLabelKey] = useState<string | null>(null);

  useEffect(() => { persistLabelSetting(LABEL_PRINT_STORAGE_KEYS.format, format); }, [format]);
  useEffect(() => { persistLabelSetting(priceVisibilityKey(format), String(showPrice)); }, [format, showPrice]);
  useEffect(() => { persistLabelSetting(LABEL_PRINT_STORAGE_KEYS.priceTier, priceTier); }, [priceTier]);
  useEffect(() => { persistLabelSetting(LABEL_PRINT_STORAGE_KEYS.codifiedPrice, String(codifiedPrice)); }, [codifiedPrice]);

  const previewWidth = format === 'retail'
    ? (settings.retail_barcode_width_mm || 72)
    : settings.barcode_width_mm;
  const previewHeight = format === 'retail'
    ? (settings.retail_barcode_height_mm || 10)
    : settings.barcode_height_mm;

  const items = variants.length > 0
    ? variants.map(variant => ({ variant, key: registryBarcodeItemKey(variant) }))
    : [{ variant: undefined as ProductVariant | undefined, key: registryBarcodeItemKey() }];

  const handlePrint = (variantKey?: string) => {
    onPrint(buildRegistryBarcodePrintItems({
      product,
      variants,
      format,
      showPrice,
      priceTier,
      codifiedPrice,
      labelOverrides: labelOverrideDrafts,
      variantKey,
    }));
  };

  const editingItem = editingLabelKey
    ? items.find(item => item.key === editingLabelKey)
    : undefined;
  const editingOverrides = editingLabelKey ? labelOverrideDrafts[editingLabelKey] || {} : {};

  const updateEditingLabelOverride = (field: keyof LabelTextOverrides, value: string) => {
    if (!editingLabelKey) return;
    setLabelOverrideDrafts(prev => ({
      ...prev,
      [editingLabelKey]: {
        ...(prev[editingLabelKey] || {}),
        [field]: value,
      },
    }));
  };

  const resetEditingLabelOverride = () => {
    if (!editingLabelKey) return;
    setLabelOverrideDrafts(prev => {
      const next = { ...prev };
      delete next[editingLabelKey];
      return next;
    });
  };

  return (
    <div className="flex h-full flex-col gap-5">
      <div className="custom-scrollbar flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <LabelPrintSettingsPanel
          layout="toolbar"
          format={format}
          showPrice={showPrice}
          priceTier={priceTier}
          onFormatChange={setFormat}
          onShowPriceChange={setShowPrice}
          onPriceTierChange={setPriceTier}
          codifiedPrice={codifiedPrice}
          onCodifiedPriceChange={setCodifiedPrice}
        />
        <Button variant="primary" icon={Printer} onClick={() => handlePrint()} title="Εκτύπωση όλων των ετικετών με τις επιλεγμένες ρυθμίσεις">Εκτύπωση όλων</Button>
      </div>

      <div className="grid grid-cols-1 gap-x-6 gap-y-7 pb-2 sm:grid-cols-2 xl:grid-cols-3">
        {items.map(({ variant, key }) => {
          const edited = hasLabelTextOverrides(labelOverrideDrafts[key]);

          return (
            <div key={key} className="flex min-w-0 flex-col gap-2.5">
              <div className="custom-scrollbar relative flex min-h-28 w-full items-center justify-center overflow-x-auto rounded-xl bg-slate-100 p-3">
                <div className={`${format === 'retail' ? 'origin-center scale-110' : ''} transition-transform`}>
                  <BarcodeView
                                settings={settings}
                    product={product}
                    variant={variant}
                    width={previewWidth}
                    height={previewHeight}
                    format={format}
                    showPrice={showPrice}
                    priceTier={priceTier}
                    codifiedPrice={codifiedPrice}
                    labelOverrides={labelOverrideDrafts[key]}
                  />
                </div>
              </div>

              <div className="flex items-center gap-1">
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold">
                  <SkuColorizedText sku={product.sku} suffix={variant?.suffix || ''} gender={product.gender} />
                </div>
                <div className="truncate text-xs text-slate-500">{variant ? variant.description : product.category}</div>
              </div>

                <IconButton
                  icon={Eye}
                  label={edited ? 'Προεπισκόπηση / επεξεργασία ετικέτας (έχει αλλαγές)' : 'Προεπισκόπηση / επεξεργασία ετικέτας'}
                  onClick={() => setEditingLabelKey(key)}
                  className={edited ? 'bg-laurel-50 text-laurel-700' : ''}
                />
                <Button size="sm" icon={Printer} onClick={() => handlePrint(key)}>Εκτύπωση</Button>
              </div>
            </div>
          );
        })}
      </div>

      {editingItem && (
        <LabelPreviewEditModal
                    settings={settings}
          product={product}
          variant={editingItem.variant}
          format={format}
          showPrice={showPrice}
          priceTier={priceTier}
          codifiedPrice={codifiedPrice}
          width={previewWidth}
          height={previewHeight}
          overrides={editingOverrides}
          onChangeField={updateEditingLabelOverride}
          onReset={resetEditingLabelOverride}
          onClose={() => setEditingLabelKey(null)}
        />
      )}
    </div>
  );
});

BarcodeGallery.displayName = 'BarcodeGallery';

export default BarcodeGallery;
