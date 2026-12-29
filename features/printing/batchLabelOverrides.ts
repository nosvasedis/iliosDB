export interface BatchLabelOverrideKeyInput {
  sku: string;
  size?: string;
  /** 0 for the first line with this code and size, 1 for the next one. */
  occurrence: number;
}

/** Independent of quantity and line number, so a label edit survives changes elsewhere in the queue. */
export function buildBatchLabelOverrideKey({ sku, size, occurrence }: BatchLabelOverrideKeyInput): string {
  return [sku.trim().toUpperCase(), size?.trim().toUpperCase() || '', occurrence].join('|');
}
