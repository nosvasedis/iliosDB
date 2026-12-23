import React from 'react';
import { HandHeart } from 'lucide-react';

interface Props {
  compact?: boolean;
  className?: string;
  /** Optional consignment code shown after the marker (production / finder). */
  code?: string | null;
}

/** Restrained violet marker used across orders, production, and Παρακαταθήκες. */
export default function ConsignmentBadge({ compact = false, className = '', code }: Props) {
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md bg-violet-50 font-medium text-violet-700 ${
        compact ? 'px-1.5 py-0.5 text-[11px]' : 'px-2 py-0.5 text-[11px]'
      } ${className}`.trim()}
    >
      <HandHeart size={compact ? 10 : 12} aria-hidden />
      {code ? `Παρακαταθήκη · ${code}` : 'Παρακαταθήκη'}
    </span>
  );
}
