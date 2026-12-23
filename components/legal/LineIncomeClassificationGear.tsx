import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Settings } from 'lucide-react';
import { AadeDocumentType } from '../../types';
import {
  formatAadeIncomeCategoryLabel,
  formatAadeIncomeTypeLabel,
  getAllowedIncomeCategoryOptions,
} from '../../utils/legalDocuments';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import IncomeClassificationTypeSelect from './IncomeClassificationTypeSelect';
import { fieldLabelClass } from './issue/ui';

interface LineIncomeClassificationGearProps {
  documentType: AadeDocumentType;
  category: string;
  type: string;
  onCategoryChange: (category: string) => void;
  onTypeChange: (type: string) => void;
  disabled?: boolean;
}

export default function LineIncomeClassificationGear({
  documentType,
  category,
  type,
  onCategoryChange,
  onTypeChange,
  disabled = false,
}: LineIncomeClassificationGearProps) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [style, setStyle] = useState<React.CSSProperties>({});
  const categoryOptions = getAllowedIncomeCategoryOptions(documentType);
  const tooltip = `${formatAadeIncomeCategoryLabel(category)} · ${formatAadeIncomeTypeLabel(type)}`;

  useEffect(() => {
    if (!open) return undefined;
    const updatePosition = () => {
      const button = buttonRef.current;
      if (!button) return;
      const rect = button.getBoundingClientRect();
      const width = 288;
      const left = Math.min(Math.max(8, rect.right - width), window.innerWidth - width - 8);
      setStyle({
        position: 'fixed',
        top: rect.bottom + 6,
        left,
        width,
        zIndex: 80,
      });
    };
    updatePosition();
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (buttonRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      setOpen(false);
    };
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    window.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('mousedown', onPointerDown);
    };
  }, [open]);

  useEscapeToClose(() => { setOpen(false); buttonRef.current?.focus(); }, !open);

  if (documentType === '9.3') return null;

  return (
    <div className="relative shrink-0">
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="Χαρακτηρισμοί myDATA"
        title={tooltip}
        onClick={() => setOpen((current) => !current)}
        className="grid h-10 w-10 place-items-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-800 disabled:opacity-40 sm:h-8 sm:w-8"
      >
        <Settings size={15} />
      </button>
      {open && typeof document !== 'undefined' ? createPortal(
        <div
          ref={popoverRef}
          role="dialog"
          aria-labelledby={titleId}
          style={style}
          className="rounded-xl border border-slate-200 bg-white p-4 shadow-lg"
        >
          <div id={titleId} className="mb-3 text-sm font-semibold text-slate-900">
            Χαρακτηρισμοί myDATA
          </div>
          <label className="mb-3 block">
            <span className={fieldLabelClass}>Κωδικός κατηγορίας χαρακτ.</span>
            <select
              value={category}
              onChange={(event) => onCategoryChange(event.target.value)}
              className="h-10 w-full rounded-lg border border-slate-200 bg-white px-2 text-base text-slate-800 outline-hidden transition-colors hover:border-slate-300 focus:border-laurel-500 focus:ring-2 focus:ring-laurel-500/20 sm:h-8 sm:text-xs"
            >
              {categoryOptions.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className={fieldLabelClass}>Κωδικός τύπου χαρακτ.</span>
            <IncomeClassificationTypeSelect
              documentType={documentType}
              category={category}
              value={type}
              onChange={onTypeChange}
              showCategoryHint={false}
            />
          </label>
        </div>,
        document.body,
      ) : null}
    </div>
  );
}
