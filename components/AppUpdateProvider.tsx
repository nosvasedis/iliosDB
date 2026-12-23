import React, { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { appUpdates, startUpdateRuntime } from '../lib/appUpdates';
import { AppUpdateNotice, RestartVeil } from './AppUpdateNotice';

const NotificationCornerContext = createContext<HTMLElement | null>(null);
export const useNotificationCorner = () => useContext(NotificationCornerContext);

export function AppUpdateProvider({ children }: { children: React.ReactNode }) {
  const state = useSyncExternalStore(appUpdates.subscribe, appUpdates.getSnapshot);
  const [activityHost, setActivityHost] = useState<HTMLDivElement | null>(null);
  const workspace = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLSpanElement>(null);
  const queryClient = useQueryClient();
  useEffect(() => startUpdateRuntime(Boolean((import.meta as any).env?.PROD)), []);
  useEffect(() => {
    const id = {};
    const update = () => appUpdates.setBlocker(id, { label: 'Αποθήκευση σε εξέλιξη', busy: queryClient.isMutating() > 0 });
    update();
    const unsubscribe = queryClient.getMutationCache().subscribe(update);
    return () => { unsubscribe(); appUpdates.setBlocker(id); };
  }, [queryClient]);
  useEffect(() => {
    if (!state.restarting) return;
    workspace.current?.setAttribute('inert', '');
    // Editors rendered through a portal are siblings of #root, so the workspace
    // wrapper's inert attribute alone cannot protect their keyboard inputs.
    const portals = Array.from(document.body.children).filter((element) =>
      element instanceof HTMLElement && !element.contains(workspace.current) && !element.hasAttribute('inert'),
    );
    portals.forEach(element => element.setAttribute('inert', ''));
    return () => {
      workspace.current?.removeAttribute('inert');
      portals.forEach(element => element.removeAttribute('inert'));
    };
  }, [state.restarting]);
  const visible = state.availableBuildId || state.reason;
  return (
    <NotificationCornerContext.Provider value={activityHost}>
      <div ref={workspace} style={{ display: 'contents' }} aria-busy={state.restarting || undefined}>{children}</div>
      <div className="ilios-notification-corner fixed left-4 bottom-4 z-250 flex flex-col gap-2 pointer-events-none print:hidden">
        {visible ? (
          <AppUpdateNotice
            state={state}
            markRef={mark}
            onRestart={() => void appUpdates.restart()}
            onDefer={appUpdates.defer}
            onExpand={appUpdates.expand}
          />
        ) : null}
        <div ref={setActivityHost} className="flex flex-col min-h-0 overflow-hidden pointer-events-none" />
      </div>
      <RestartVeil active={state.restarting} markRef={mark} />
    </NotificationCornerContext.Provider>
  );
}
