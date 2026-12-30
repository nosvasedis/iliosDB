import React from 'react';
import NumberFlow, { useIsSupported } from '@number-flow/react';
import { formatDecimal } from '../../utils/numberFormat';
import { cssEase, DURATION } from './motion';

const ROLL = { duration: DURATION.count, easing: cssEase('settle') };
/** The soft edge above and below the digits (0.25em) must not push the line apart: it sits exactly where plain text would. */
const IN_LINE: React.CSSProperties = { marginBlock: '-0.25em' };
const FADE = { duration: 200, easing: 'ease-out' };

/**
 * A total that changes while it is being watched: only the digits that changed roll.
 * For the few numbers that sum up the work, never for every row of a table.
 * Shows exactly what `formatDecimal` shows; without browser support it is plain text.
 */
export default function LiveNumber({ value, decimals = 0, prefix = '', suffix = '', className }: {
  value: number | null | undefined;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  className?: string;
}) {
  const supported = useIsSupported();
  const shown = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  if (!supported) return <span className={className}>{prefix}{formatDecimal(shown, decimals)}{suffix}</span>;
  return (
    <NumberFlow
      value={shown}
      locales="el-GR"
      format={{ useGrouping: true, minimumFractionDigits: decimals, maximumFractionDigits: decimals }}
      prefix={prefix}
      suffix={suffix}
      transformTiming={ROLL}
      spinTiming={ROLL}
      opacityTiming={FADE}
      style={IN_LINE}
      className={className}
    />
  );
}

/** Same look as `formatCurrency`. */
export const LiveCurrency = ({ value, decimals = 2, prefix, className }: { value: number | null | undefined; decimals?: 0 | 2; prefix?: string; className?: string }) => (
  <LiveNumber value={value} decimals={decimals} prefix={prefix} suffix={'\u00a0€'} className={className} />
);
