import React from 'react';
import { calendarDaysUntil, formatGreekDateOnly } from '../../../features/customerService';
import { CustomerAvatar } from '../../customers/customerUi';

export interface ActivityItem {
  id: string;
  recordId: string;
  label: string;
  note?: string | null;
  at: string;
  code: string;
  customerId: string;
  customerName: string;
}

function localDay(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function dayTitle(day: string): string {
  const days = calendarDaysUntil(day);
  if (days === 0) return 'Σήμερα';
  if (days === -1) return 'Χθες';
  return formatGreekDateOnly(`${day}T12:00:00`);
}

const timeOf = (value: string) => new Intl.DateTimeFormat('el-GR', { hour: '2-digit', minute: '2-digit' }).format(new Date(value));

/** Οι κινήσεις ομαδοποιημένες ανά ημέρα· κάθε γραμμή ανοίγει την εγγραφή. */
export default function ActivityFeed({ items, onOpen }: { items: ActivityItem[]; onOpen: (recordId: string) => void }) {
  if (items.length === 0) return <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-400">Δεν υπάρχουν κινήσεις.</p>;
  const days: Array<{ day: string; items: ActivityItem[] }> = [];
  for (const item of items) {
    const day = localDay(item.at);
    const last = days[days.length - 1];
    if (last && last.day === day) last.items.push(item);
    else days.push({ day, items: [item] });
  }
  return (
    <div className="space-y-4">
      {days.map((group) => (
        <section key={group.day} aria-label={dayTitle(group.day)}>
          <h2 className="mb-1.5 px-1 text-[11px] font-black uppercase tracking-widest text-slate-400">{dayTitle(group.day)}</h2>
          <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200/70 bg-white shadow-xs">
            {group.items.map((item) => (
              <button key={item.id} type="button" className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition hover:bg-slate-50" onClick={() => onOpen(item.recordId)}>
                <CustomerAvatar name={item.customerName} seed={item.customerId} size={34} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-slate-800"><strong className="font-black">{item.label}</strong>{item.note ? <span className="text-slate-500"> · {item.note}</span> : null}</span>
                  <span className="block truncate text-xs text-slate-500">{item.customerName} · <span className="font-mono">{item.code}</span></span>
                </span>
                <span className="shrink-0 text-xs font-bold tabular-nums text-slate-400">{timeOf(item.at)}</span>
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
