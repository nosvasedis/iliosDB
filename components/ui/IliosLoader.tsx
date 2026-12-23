import React, { useState } from 'react';
import BrandMark from './BrandMark';
import Spinner from './Spinner';

/** What is about to appear: rows, photo cards, columns of work, or an action being carried out. */
export type LoaderShape = 'list' | 'cards' | 'board' | 'busy';

interface IliosLoaderProps {
  variant?: 'screen' | 'section';
  shape?: LoaderShape;
  /** The page title is loading too, not only the content under it. */
  withHeader?: boolean;
  className?: string;
  label?: string;
  detail?: string;
}

const Bone = ({ className = '', style }: { className?: string; style?: React.CSSProperties }) => <span className={`ilios-bone block ${className}`} style={style} />;
const ROW_WIDTHS = ['46%', '62%', '38%', '54%', '42%', '58%', '48%'];

const ListBones = () => (
  <span className="block divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white">
    {ROW_WIDTHS.map((width, index) => (
      <span key={index} className="flex h-16 items-center gap-3 px-4">
        <Bone className="h-10 w-10 shrink-0 rounded-xl" />
        <span className="min-w-0 flex-1 space-y-2"><Bone className="h-3 rounded-full" style={{ width }} /><Bone className="h-2.5 w-1/4 rounded-full" /></span>
        <Bone className="h-3 w-16 shrink-0 rounded-full" />
      </span>
    ))}
  </span>
);

const CardBones = () => (
  <span className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 lg:grid-cols-5 lg:gap-x-5">
    {Array.from({ length: 10 }, (_, index) => (
      <span key={index} className={`block ${index > 5 ? 'max-lg:hidden' : ''}`}>
        <Bone className="aspect-square w-full rounded-2xl" />
        <span className="flex justify-between px-0.5 pt-3"><Bone className="h-3 w-2/5 rounded-full" /><Bone className="h-3 w-1/4 rounded-full" /></span>
      </span>
    ))}
  </span>
);

const BoardBones = () => (
  <span className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
    {[3, 2, 4, 1].map((cards, column) => (
      <span key={column} className={`block space-y-3 rounded-2xl bg-slate-100 p-3 ${column > 1 ? 'max-lg:hidden' : ''}`}>
        <Bone className="h-3 w-1/2 rounded-full" />
        {Array.from({ length: cards }, (_, index) => <span key={index} className="block space-y-2 rounded-xl bg-white p-3"><Bone className="h-3 w-3/4 rounded-full" /><Bone className="h-2.5 w-1/2 rounded-full" /></span>)}
      </span>
    ))}
  </span>
);

/**
 * `screen` is the opening of the app and matches the markup in index.html, so the two read as one.
 * `section` draws the outline of what is coming; an action in progress (`busy`) says what it is.
 */
export default function IliosLoader({ variant = 'section', shape, withHeader = false, className = '', label, detail }: IliosLoaderProps) {
  // Several openings follow each other while the app starts: each picks the movement up where it was.
  const [phase] = useState(() => ({ '--splash-phase': `-${Math.round(performance.now())}ms` }) as React.CSSProperties);
  const spoken = [label ?? 'Φόρτωση', detail].filter(Boolean).join(' - ');

  if (variant === 'screen') {
    return (
      <div className={`ilios-splash ${className}`} role="status" aria-label={spoken} style={phase}>
        <span className="ilios-splash-sun"><BrandMark size={72} /></span>
        <span className="ilios-splash-name">Ilios Kosmima</span>
        <span className="ilios-splash-bar" aria-hidden="true" />
        {/* Only a slow start needs words. */}
        {detail ? <span className="ilios-splash-detail">{detail}…</span> : null}
      </div>
    );
  }

  const kind = shape ?? (label ? 'busy' : 'list');
  if (kind === 'busy') {
    return (
      <div className={`flex min-h-[320px] w-full flex-col items-center justify-center gap-3 text-center ${className}`} role="status" aria-label={spoken}>
        <Spinner size={28} className="text-laurel-600" />
        <p className="text-sm font-medium text-slate-600">{label ?? detail ?? 'Φόρτωση…'}</p>
      </div>
    );
  }

  return (
    <div className={`ilios-bones w-full overflow-hidden ${withHeader ? 'max-lg:p-4' : 'py-3'} ${className}`} role="status" aria-label={spoken}>
      {withHeader ? (
        <span className="mb-5 block" aria-hidden>
          <span className="flex h-11 items-center gap-3"><Bone className="h-10 w-10 rounded-xl" /><Bone className="h-4 w-40 rounded-full" /></span>
          <Bone className="mt-3 h-11 w-full rounded-xl" />
        </span>
      ) : null}
      <span className="block" aria-hidden>{kind === 'cards' ? <CardBones /> : kind === 'board' ? <BoardBones /> : <ListBones />}</span>
    </div>
  );
}
