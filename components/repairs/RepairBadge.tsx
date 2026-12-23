import React from 'react';
import { Wrench } from 'lucide-react';

interface Props {
  compact?: boolean;
  className?: string;
  /** Optional repair code shown after the marker (production / finder). */
  code?: string | null;
}

/** Restrained sky marker used across production, customer cards, and Επισκευές. */
export default function RepairBadge({ compact = false, className = '', code }: Props) {
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md bg-sky-50 font-medium text-sky-800 ${
        compact ? 'px-1.5 py-0.5 text-[11px]' : 'px-2 py-0.5 text-[11px]'
      } ${className}`.trim()}
    >
      <Wrench size={compact ? 10 : 12} aria-hidden />
      {code ? `Επισκευή · ${code}` : 'Επισκευή'}
    </span>
  );
}
