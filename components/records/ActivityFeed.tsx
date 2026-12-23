import React from 'react';
import { calendarDaysUntil, formatGreekDateOnly } from '../../features/records';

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
  if (items.length === 0) return <p className="rounded-2xl border border-dashed border-slate-300 bg-white/50 p-10 text-center text-sm text-slate-500">Δεν υπάρχουν κινήσεις.</p>;
  const days: Array<{ day: string; items: ActivityItem[] }> = [];
  for (const item of items) {
    const day = localDay(item.at);
    const last = days[days.length - 1];
    if (last && last.day === day) last.items.push(item);
    else days.push({ day, items: [item] });
  }
  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
      {days.map((group) => (
        <section key={group.day} aria-label={dayTitle(group.day)} className="border-b border-slate-200 last:border-b-0">
          <h2 className="border-b border-slate-100 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-600">{dayTitle(group.day)}</h2>
          <div className="divide-y divide-slate-100">
            {group.items.map((item) => (
              <button key={item.id} type="button" className="flex w-full items-baseline gap-4 px-4 py-3 text-left text-sm transition-colors hover:bg-slate-50" onClick={() => onOpen(item.recordId)}>
                <span className="w-12 shrink-0 text-xs tabular-nums text-slate-500">{timeOf(item.at)}</span>
                <span className="min-w-0 flex-1 sm:flex sm:items-baseline sm:gap-4">
                  <span className="block min-w-0 text-slate-900 sm:w-2/5 sm:truncate"><strong className="font-semibold">{item.label}</strong>{item.note ? <span className="text-slate-500"> · {item.note}</span> : null}</span>
                  <span className="block min-w-0 truncate text-slate-600 sm:flex-1">{item.customerName}</span>
                </span>
                <span className="shrink-0 font-mono text-xs text-slate-500">{item.code}</span>
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
