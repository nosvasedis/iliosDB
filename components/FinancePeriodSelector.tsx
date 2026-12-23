import React from 'react';
import { FINANCE_PERIOD_OPTIONS, FinancePeriodMode } from '../utils/financeAnalytics';
import { SegmentedControl } from './ui/kit';

interface Props {
  value: FinancePeriodMode;
  onChange: (mode: FinancePeriodMode) => void;
}

const OPTIONS = FINANCE_PERIOD_OPTIONS.map(({ mode, label }) => ({ value: mode, label }));

export default function FinancePeriodSelector({ value, onChange }: Props) {
  return <SegmentedControl value={value} options={OPTIONS} onChange={onChange} label="Περίοδος" />;
}
