import React from 'react';
import type { ProductionBatch, RepairItem } from '../../types';
import { getRepairProductionPresentation } from '../../features/repairs';

export default function RepairStageBadge({
  item,
  batch,
  className = '',
}: {
  item: RepairItem;
  batch?: ProductionBatch | null;
  className?: string;
}) {
  const presentation = getRepairProductionPresentation(item, batch);
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium ${presentation.className} ${className}`}>
      {presentation.label}
    </span>
  );
}
