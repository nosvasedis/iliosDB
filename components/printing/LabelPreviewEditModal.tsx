import React, { useId } from 'react';
import { createPortal } from 'react-dom';
import { RotateCcw, Save, Tag } from 'lucide-react';
import { GlobalSettings, Product, ProductVariant } from '../../types';
import LabelPreview from './LabelPreview';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import { Button, DIALOG, DialogFooter, DialogHeader, Field, INPUT, OVERLAY } from '../ui/kit';
import {
  buildLabelText,
  LabelPriceTier,
  LabelTextOverrides,
} from '../../features/printing/labelText';
import {
  LABEL_TEXT_OVERRIDE_FIELDS,
  LabelPrintFormat,
} from '../../features/printing/labelPrintSettings';

interface LabelPreviewEditModalProps {
    settings?: GlobalSettings;
  product: Product;
  variant?: ProductVariant;
  size?: string;
  format: LabelPrintFormat;
  showPrice: boolean;
  priceTier: LabelPriceTier;
  codifiedPrice?: boolean;
  overrides: LabelTextOverrides;
  onChangeField: (field: keyof LabelTextOverrides, value: string) => void;
  onReset: () => void;
  onClose: () => void;
}

const LabelPreviewEditModal: React.FC<LabelPreviewEditModalProps> = ({
    settings,
  product,
  variant,
  size,
  format,
  showPrice,
  priceTier,
  codifiedPrice = false,
  overrides,
  onChangeField,
  onReset,
  onClose,
}) => {
  const labelText = buildLabelText({
        settings,    product,
    variant,
    format,
    size,
    showPrice,
    priceTier,
    codifiedPrice,
    overrides,
  });

  const titleId = useId();
  useEscapeToClose(onClose);

  return createPortal(
    <div className={`fixed inset-0 z-250 flex items-center justify-center p-4 ${OVERLAY}`}>
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className={`${DIALOG} w-full max-w-4xl`}>
        <DialogHeader
          icon={Tag}
          titleId={titleId}
          title="Προεπισκόπηση / Επεξεργασία ετικέτας"
          description={<>Το QR κρατά τον πραγματικό κωδικό <span className="font-mono font-semibold text-slate-700">{labelText.sourceSku}</span>.</>}
          onClose={onClose}
        />

        <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="flex min-h-[260px] items-center justify-center overflow-auto bg-slate-200 p-6">
            <LabelPreview
              settings={settings}
              product={product}
              variant={variant}
              format={format}
              size={size}
              showPrice={showPrice}
              priceTier={priceTier}
              codifiedPrice={codifiedPrice}
              labelOverrides={overrides}
              className={format === 'retail' ? 'max-w-2xl' : 'max-w-sm'}
            />
          </div>

          <div className="space-y-4 border-slate-200 p-5 lg:border-l">
            <p className="rounded-xl bg-amber-50 px-3 py-2.5 text-xs font-medium leading-relaxed text-amber-900">
              Αλλάζει μόνο η εμφάνιση αυτής της ετικέτας. {format === 'retail' ? 'Το QR κρατά τον αρχικό κωδικό. Χωρίς τιμή εμφανίζεται το ILIOS KOSMIMA.' : 'Ό,τι αφήσετε κενό δεν τυπώνεται.'}
            </p>

            {LABEL_TEXT_OVERRIDE_FIELDS.filter(([field]) =>
              format !== 'retail' || field === 'displaySku' || (field === 'price' && showPrice)
            ).map(([field, label]) => (
              <Field key={field} label={label}>
                <input
                  type="text"
                  value={labelText[field]}
                  onChange={(event) => onChangeField(field, event.target.value)}
                  className={INPUT}
                />
              </Field>
            ))}
          </div>
        </div>

        <DialogFooter>
          <Button variant="quiet" icon={RotateCcw} onClick={onReset}>Αρχικό κείμενο</Button>
          <Button variant="primary" icon={Save} onClick={onClose}>Αποθήκευση για αυτή την εκτύπωση</Button>
        </DialogFooter>
      </div>
    </div>,
    document.body,
  );
};

export default LabelPreviewEditModal;
