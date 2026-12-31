import React from 'react';
import { LabelPriceTier } from '../../features/printing/labelText';
import { LabelPrintFormat, readPriceVisibility } from '../../features/printing/labelPrintSettings';

interface LabelPrintSettingsPanelProps {
  format: LabelPrintFormat;
  showPrice: boolean;
  priceTier: LabelPriceTier;
  onFormatChange: (format: LabelPrintFormat) => void;
  onShowPriceChange: (showPrice: boolean) => void;
  onPriceTierChange: (priceTier: LabelPriceTier) => void;
  /** Codified price (1 + cents + 9). The toggle renders only when a handler is given. */
  codifiedPrice?: boolean;
  onCodifiedPriceChange?: (codifiedPrice: boolean) => void;
  layout?: 'stack' | 'inline' | 'toolbar';
}

const fieldLabel = 'mb-1.5 text-xs font-semibold text-slate-600';

/** Two choices side by side, filling the width of the panel. */
function Choice<T extends string>({ label, value, options, onChange, disabled }: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string; title?: string }>;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <div className={disabled ? 'opacity-40' : ''}>
      <p className={fieldLabel}>{label}</p>
      <div role="group" aria-label={label} className="flex gap-0.5 rounded-xl bg-slate-200/60 p-1">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            title={option.title}
            aria-pressed={value === option.value}
            disabled={disabled}
            onClick={() => onChange(option.value)}
            className={`min-h-8 min-w-0 flex-1 rounded-lg px-2 py-1 text-xs font-semibold tabular-nums transition-colors ${value === option.value ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-900'}`}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

const LabelPrintSettingsPanel: React.FC<LabelPrintSettingsPanelProps> = ({
  format,
  showPrice,
  priceTier,
  onFormatChange,
  onShowPriceChange,
  onPriceTierChange,
  codifiedPrice = false,
  onCodifiedPriceChange,
  layout = 'stack',
}) => {
  const changeFormat = (next: LabelPrintFormat) => {
    if (next === format) return;
    onFormatChange(next);
    onShowPriceChange(readPriceVisibility(next));
  };
  const canCodify = Boolean(onCodifiedPriceChange);

  if (layout === 'toolbar') {
    const selectClass = 'h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-700 outline-hidden transition-colors hover:border-slate-300 focus:border-laurel-500 focus:ring-3 focus:ring-laurel-500/15 disabled:opacity-40';
    return (
      <div className="flex flex-1 flex-nowrap items-center gap-3 whitespace-nowrap">
        <label className="flex shrink-0 items-center gap-2 text-xs font-medium text-slate-600" title="Διαστάσεις και διάταξη της ετικέτας">
          Μορφή
          <select aria-label="Μορφή ετικέτας" value={format} onChange={e => changeFormat(e.target.value as LabelPrintFormat)} className={selectClass}>
            <option value="standard">Χονδρική</option>
            <option value="retail">Λιανική</option>
          </select>
        </label>
        <label className="flex shrink-0 cursor-pointer items-center gap-2 border-l border-slate-200 pl-3 text-xs font-medium text-slate-600" title="Εμφάνιση τιμής στην εκτυπωμένη ετικέτα">
          <input type="checkbox" checked={showPrice} onChange={e => onShowPriceChange(e.target.checked)} className="h-4 w-4 accent-ink" />
          {format === 'retail' ? 'Τιμή αντί ILIOS KOSMIMA' : 'Με τιμή'}
        </label>
        <select aria-label="Τιμή ετικέτας" title="Τιμή ετικέτας: χονδρική ή λιανική ×3" disabled={!showPrice} value={priceTier} onChange={e => onPriceTierChange(e.target.value as LabelPriceTier)} className={selectClass}>
          <option value="wholesale">Χονδρική</option>
          <option value="retail">Λιανική ×3</option>
        </select>
        {canCodify && (
          <label
            className={`flex shrink-0 cursor-pointer items-center gap-2 border-l border-slate-200 pl-3 text-xs font-medium text-slate-600 ${!showPrice ? 'pointer-events-none opacity-40' : ''}`}
            title="Κωδικοποιημένη τιμή: 1 + τιμή χωρίς υποδιαστολή + 9 (π.χ. 32,20€ → 132209)"
          >
            <input type="checkbox" checked={codifiedPrice} disabled={!showPrice} onChange={e => onCodifiedPriceChange?.(e.target.checked)} className="h-4 w-4 accent-ink" />
            Κωδικοποιημένη
          </label>
        )}
      </div>
    );
  }

  const formatChoice = (
    <Choice<LabelPrintFormat>
      label="Μορφή ετικέτας"
      value={format}
      onChange={changeFormat}
      options={[{ value: 'standard', label: 'Χονδρική' }, { value: 'retail', label: 'Λιανική' }]}
    />
  );
  const showPriceChoice = (
    <Choice
      label={format === 'retail' ? 'Τιμή αντί ILIOS KOSMIMA' : 'Εμφάνιση τιμής'}
      value={showPrice ? 'yes' : 'no'}
      onChange={(next) => onShowPriceChange(next === 'yes')}
      options={[{ value: 'yes', label: 'Ναι' }, { value: 'no', label: 'Όχι' }]}
    />
  );
  const priceTierChoice = (
    <Choice<LabelPriceTier>
      label="Τιμή ετικέτας"
      value={priceTier}
      disabled={!showPrice}
      onChange={onPriceTierChange}
      options={[{ value: 'wholesale', label: 'Χονδρική' }, { value: 'retail', label: 'Λιανική ×3' }]}
    />
  );
  const codifiedChoice = canCodify ? (
    <Choice
      label="Μορφή τιμής"
      value={codifiedPrice ? 'code' : 'amount'}
      disabled={!showPrice}
      onChange={(next) => onCodifiedPriceChange?.(next === 'code')}
      options={[
        { value: 'amount', label: '32,20€' },
        { value: 'code', label: 'Κωδικός 132209', title: 'Κωδικοποιημένη τιμή: 1 + τιμή χωρίς υποδιαστολή + 9' },
      ]}
    />
  ) : null;

  if (layout === 'inline') {
    return (
      <div className="flex min-w-0 flex-1 flex-wrap items-end gap-3">
        <div className="min-w-[220px] flex-1">{formatChoice}</div>
        <div className="min-w-[140px] flex-1">{showPriceChoice}</div>
        <div className="min-w-[200px] flex-1">{priceTierChoice}</div>
        {codifiedChoice && <div className="min-w-[220px] flex-1">{codifiedChoice}</div>}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {formatChoice}
      {showPriceChoice}
      {priceTierChoice}
      {codifiedChoice}
    </div>
  );
};

export default LabelPrintSettingsPanel;
