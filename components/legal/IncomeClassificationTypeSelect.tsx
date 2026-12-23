import React from 'react';
import { AadeDocumentType } from '../../types';
import { formatAadeIncomeCategoryLabel, getAllowedIncomeTypeOptions } from '../../utils/legalDocuments';

interface IncomeClassificationTypeSelectProps {
  documentType: AadeDocumentType;
  category: string;
  value: string;
  onChange: (value: string) => void;
  className?: string;
  showCategoryHint?: boolean;
  selectClassName?: string;
}

export default function IncomeClassificationTypeSelect({
  documentType,
  category,
  value,
  onChange,
  className = '',
  showCategoryHint = true,
  selectClassName = '',
}: IncomeClassificationTypeSelectProps) {
  if (documentType === '9.3') {
    return (
      <span className={`text-xs text-slate-500 ${className}`}>
        Διακίνηση (χωρίς Ε3)
      </span>
    );
  }

  const options = getAllowedIncomeTypeOptions(documentType, category);
  const currentValue = value || '';

  return (
    <div className={className}>
      <select
        value={currentValue}
        onChange={(event) => onChange(event.target.value)}
        className={`w-full min-w-40 h-10 rounded-lg border border-slate-200 bg-white px-2 text-base text-slate-800 outline-hidden transition-colors hover:border-slate-300 focus:border-laurel-500 focus:ring-2 focus:ring-laurel-500/20 sm:h-8 sm:text-xs ${selectClassName}`}
        title="Χαρακτηρισμός εσόδου myDATA (classificationType)"
      >
        {!currentValue && <option value="">— Επιλογή χαρακτηρισμού —</option>}
        {!options.some((option) => option.value === currentValue) && currentValue && (
          <option value={currentValue}>{currentValue}</option>
        )}
        {options.map((option) => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </select>
      {showCategoryHint && category && (
        <div
          className="mt-0.5 truncate text-[11px] text-slate-500"
          title={formatAadeIncomeCategoryLabel(category)}
        >
          {formatAadeIncomeCategoryLabel(category)}
        </div>
      )}
    </div>
  );
}
