import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronUp, PencilLine, RefreshCw, WifiOff } from 'lucide-react';
import type { UpdateSnapshot } from '../lib/appUpdates';
import BrandMark from './ui/BrandMark';
import Spinner from './ui/Spinner';

const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
const MORPH_MS = 340;
const FLIGHT_MS = 560;
const VEIL_LEAVE_MS = 240;
const PANEL_WIDTH = 'min(22rem, calc(100vw - 2rem))';

const calmMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const canAnimate = (element: HTMLElement | null): element is HTMLElement => !!element && typeof element.animate === 'function' && !calmMotion();

/** The frame grows and shrinks to whatever it holds, instead of jumping from one size to the other. */
function useSizeMorph(ref: React.RefObject<HTMLElement | null>) {
  const last = useRef<{ width: number; height: number; radius: string } | null>(null);
  const running = useRef<Animation | null>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    // Interrupted half way: carry on from the size on screen.
    const playing = running.current?.playState === 'running';
    const from = playing
      ? { width: element.offsetWidth, height: element.offsetHeight, radius: getComputedStyle(element).borderRadius }
      : last.current;
    running.current?.cancel();
    const to = { width: element.offsetWidth, height: element.offsetHeight, radius: getComputedStyle(element).borderRadius };
    last.current = to;
    if (!from || !canAnimate(element) || (from.width === to.width && from.height === to.height)) return;
    running.current = element.animate(
      [
        { width: `${from.width}px`, height: `${from.height}px`, borderRadius: from.radius, overflow: 'hidden' },
        { width: `${to.width}px`, height: `${to.height}px`, borderRadius: to.radius, overflow: 'hidden' },
      ],
      { duration: MORPH_MS, easing: EASE },
    );
  });
  useEffect(() => () => running.current?.cancel(), []);
}

/** The Ilios sun inside a thin ring: closed when the app can restart, open while something is still pending. */
function UpdateMark({ size, ready, markRef }: { size: number; ready: boolean; markRef?: React.Ref<HTMLSpanElement> }) {
  const box = size + 12;
  return (
    <span aria-hidden className="relative grid shrink-0 place-items-center" style={{ width: box, height: box }}>
      <svg viewBox="0 0 48 48" className="absolute inset-0 -rotate-90 text-gold-400" fill="none" strokeWidth={1.75}>
        <circle cx="24" cy="24" r="22.5" stroke="currentColor" className="opacity-25" />
        <circle cx="24" cy="24" r="22.5" stroke="currentColor" strokeLinecap="round" pathLength={100} className="ilios-update-ring" style={{ strokeDashoffset: ready ? 0 : 72 }} />
      </svg>
      <span ref={markRef} className="block"><BrandMark size={size} className="rounded-full" /></span>
    </span>
  );
}

export interface AppUpdateNoticeProps {
  state: UpdateSnapshot;
  onRestart: () => void;
  onDefer: () => void;
  onExpand: () => void;
  /** Where the sun sits, so the restart can carry it to the opening screen. */
  markRef: React.RefObject<HTMLSpanElement | null>;
}

/** A new version, or changes that need a restart. It waits in the corner and never interrupts work. */
export function AppUpdateNotice({ state, onRestart, onDefer, onExpand, markRef }: AppUpdateNoticeProps) {
  const frame = useRef<HTMLElement>(null);
  const moveFocus = useRef(false);
  const [hadPending, setHadPending] = useState(false);
  useSizeMorph(frame);

  const title = state.availableBuildId ? 'Διαθέσιμη ενημέρωση' : 'Επανεκκίνηση εφαρμογής';
  const pending = [...new Map(state.blockers.map((item) => [`${item.label}|${!!item.busy}`, item])).values()];
  const blocked = pending.length > 0;
  useEffect(() => { if (blocked) setHadPending(true); }, [blocked]);

  // The button that was pressed goes away with its view: the keyboard continues on the one that replaced it.
  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    frame.current?.querySelector<HTMLElement>('[data-update-focus]')?.focus({ preventScroll: true });
  }, [state.expanded]);
  const toggle = (change: () => void) => { moveFocus.current = true; change(); };

  return (
    <section
      ref={frame}
      aria-label="Ενημέρωση εφαρμογής"
      className={`ilios-update pointer-events-auto max-h-full w-fit shrink-0 self-start overflow-y-auto border border-slate-200 bg-white text-slate-900 ${state.expanded ? 'rounded-2xl' : 'rounded-[1.75rem]'}`}
    >
      {!state.expanded ? (
        <button
          key="pill"
          type="button"
          data-update-focus
          onClick={() => toggle(onExpand)}
          className="ilios-press ilios-panel-in group flex min-h-11 w-max items-center gap-2 rounded-full py-1 pl-1 pr-3.5 text-sm font-semibold outline-hidden transition-colors hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-laurel-600"
        >
          <UpdateMark size={26} ready={!blocked} markRef={markRef} />
          {title}
          <ChevronUp size={15} className="text-slate-400 transition-transform duration-200 group-hover:-translate-y-0.5" aria-hidden />
        </button>
      ) : (
        <div key="panel" className="ilios-panel-in" style={{ width: PANEL_WIDTH }}>
          <div className="flex items-start gap-3 px-4 pt-4">
            <UpdateMark size={38} ready={!blocked} markRef={markRef} />
            <div className="min-w-0 flex-1 pt-0.5">
              <p role="status" className="font-display text-base font-semibold leading-snug">{title}</p>
              <p className="mt-0.5 text-sm leading-relaxed text-slate-500">{state.reason || 'Συνεχίστε την εργασία σας. Επανεκκινήστε όταν είστε έτοιμοι.'}</p>
            </div>
          </div>

          {blocked ? (
            <div id="restart-blockers" className="mx-4 mt-3.5 border-t border-slate-100 pt-3">
              <p className="text-xs text-slate-500">Πριν από την επανεκκίνηση</p>
              <ul className="mt-1">
                {pending.map((item) => (
                  <li key={`${item.label}|${!!item.busy}`} className="ilios-panel-in flex items-center gap-2.5 py-1.5 text-sm">
                    {item.busy
                      ? <Spinner size={15} className="shrink-0 text-sky-700" />
                      : <PencilLine size={15} className="shrink-0 text-amber-700" aria-hidden />}
                    <span className="min-w-0 flex-1 font-medium wrap-anywhere">{item.label}</span>
                    <span className={`shrink-0 text-xs ${item.busy ? 'text-sky-700' : 'text-amber-700'}`}>{item.busy ? 'Ολοκληρώνεται' : 'Αποθηκεύστε ή κλείστε'}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : state.error ? (
            <p role="alert" className="ilios-panel-in mx-4 mt-3.5 flex items-start gap-2.5 border-t border-slate-100 pt-3 text-sm leading-relaxed text-red-700">
              <WifiOff size={15} className="mt-1 shrink-0" aria-hidden />{state.error}
            </p>
          ) : hadPending ? (
            <p role="status" className="ilios-panel-in mx-4 mt-3.5 flex items-center gap-2.5 border-t border-slate-100 pt-3 text-sm font-medium text-emerald-700">
              <Check size={16} className="ilios-update-check shrink-0" aria-hidden />Δεν εκκρεμεί τίποτα
            </p>
          ) : null}

          <div className="flex gap-2 p-4">
            <button
              type="button"
              data-update-focus
              onClick={onRestart}
              disabled={state.restarting || blocked}
              aria-describedby={blocked ? 'restart-blockers' : undefined}
              className="ilios-press group inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-laurel-600 px-4 text-sm font-semibold text-white outline-hidden hover:bg-laurel-700 focus-visible:ring-2 focus-visible:ring-laurel-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
            >
              <RefreshCw size={16} aria-hidden className="ilios-update-turn" />
              {state.error && !blocked ? 'Δοκιμή ξανά' : 'Επανεκκίνηση'}
            </button>
            <button
              type="button"
              disabled={state.restarting}
              onClick={() => toggle(onDefer)}
              className="ilios-press group inline-flex min-h-11 items-center gap-1 rounded-xl px-3.5 text-sm font-semibold text-slate-600 outline-hidden hover:bg-slate-100 hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-laurel-600"
            >
              Αργότερα
              <ChevronDown size={15} aria-hidden className="text-slate-400 transition-transform duration-200 group-hover:translate-y-0.5" />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

/**
 * The page gives way to the opening screen of the app. It is the same markup as index.html, so when the new
 * page arrives the sun is already in its place and the restart reads as one movement.
 */
export function RestartVeil({ active, markRef }: { active: boolean; markRef: React.RefObject<HTMLSpanElement | null> }) {
  const [shown, setShown] = useState(active);
  const sun = useRef<HTMLSpanElement>(null);
  if (active && !shown) setShown(true);

  useEffect(() => {
    if (active || !shown) return;
    const timer = setTimeout(() => setShown(false), calmMotion() ? 0 : VEIL_LEAVE_MS);
    return () => clearTimeout(timer);
  }, [active, shown]);

  useLayoutEffect(() => {
    const origin = markRef.current?.getBoundingClientRect();
    const target = sun.current;
    if (!active || !origin?.width || !canAnimate(target)) return;
    const place = target.getBoundingClientRect();
    // The sun is drawn at 72px inside its 104px glow.
    const scale = origin.width / 72;
    const x = origin.left + origin.width / 2 - (place.left + place.width / 2);
    const y = origin.top + origin.height / 2 - (place.top + place.height / 2);
    const timing = { duration: FLIGHT_MS, easing: 'cubic-bezier(0.3, 0, 0.1, 1)' };
    const flight = target.animate([{ transform: `translate(${x}px, ${y}px) scale(${scale})` }, { transform: 'none' }], timing);
    // Round in the notice, a tile on the opening screen.
    const shape = target.querySelector('img')?.animate([{ borderRadius: '50%' }, { borderRadius: '22%' }], timing);
    return () => { flight.cancel(); shape?.cancel(); };
  }, [active, shown, markRef]);

  if (!shown) return null;
  return (
    <div role="status" aria-label="Προετοιμασία επανεκκίνησης" data-leaving={!active || undefined} className="ilios-veil fixed inset-0 z-2000 cursor-wait print:hidden">
      <span aria-hidden className="ilios-veil-page absolute inset-0 bg-slate-50" />
      <div aria-hidden className="ilios-splash">
        <span ref={sun} className="ilios-splash-sun"><BrandMark size={72} /></span>
        <span className="ilios-splash-name">Ilios Kosmima</span>
        <span className="ilios-splash-bar" />
        <span className="ilios-splash-detail">Έλεγχος σύνδεσης…</span>
      </div>
    </div>
  );
}
