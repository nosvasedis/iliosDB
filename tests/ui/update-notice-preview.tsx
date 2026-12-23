// Synthetic development fixture: every state of the restart notice. No sign-in, no data, never reloads.
import React, { useRef, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import indexHtml from '../../index.html?raw';
import { AppUpdateNotice, RestartVeil } from '../../components/AppUpdateNotice';
import { createUpdateCoordinator } from '../../lib/appUpdates';

const splash = document.createElement('style');
splash.textContent = /<style>([\s\S]*?)<\/style>/.exec(indexHtml)?.[1] ?? '';
document.head.prepend(splash);

let answer: 'ok' | 'fail' = 'ok';
const updates = createUpdateCoordinator({
  buildId: 'a',
  now: () => Date.now(),
  online: () => true,
  navigate: () => undefined,
  fetch: (async () => {
    await new Promise((resolve) => setTimeout(resolve, 1200));
    if (answer === 'fail') throw new Error('offline');
    return { ok: true, json: async () => ({ buildId: 'b' }) };
  }) as unknown as typeof fetch,
});
const order = {}; const saving = {};
const actions: Record<string, () => void> = {
  reason: () => updates.requestRestart(),
  update: () => void updates.check(true),
  dirty: () => updates.setBlocker(order, { label: 'Παραγγελία πελάτη', dirty: true }),
  busy: () => updates.setBlocker(saving, { label: 'Αποθήκευση σε εξέλιξη', busy: true }),
  clear: () => { updates.setBlocker(order); updates.setBlocker(saving); },
  fail: () => { answer = 'fail'; void updates.restart(); },
};

function Fixture() {
  const state = useSyncExternalStore(updates.subscribe, updates.getSnapshot);
  const mark = useRef<HTMLSpanElement>(null);
  return (
    <>
      <div className="flex flex-wrap gap-2 p-4">{Object.entries(actions).map(([name, run]) => <button key={name} id={name} type="button" onClick={run} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm">{name}</button>)}</div>
      <div className="ilios-notification-corner pointer-events-none fixed bottom-4 left-4 z-250 flex flex-col gap-2">
        {state.reason || state.availableBuildId ? <AppUpdateNotice state={state} markRef={mark} onRestart={() => void updates.restart()} onDefer={updates.defer} onExpand={updates.expand} /> : null}
      </div>
      <RestartVeil active={state.restarting} markRef={mark} />
    </>
  );
}
createRoot(document.getElementById('root')!).render(<Fixture />);
