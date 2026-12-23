import { useEffect, useRef, useSyncExternalStore } from 'react';

/**
 * "Open this" from the search window to the page that owns it. The page picks the request up when its
 * data is ready, whether it was already on screen or is only now being opened.
 */
export type OpenRequest =
  | { kind: 'order'; id: string }
  | { kind: 'customer'; id: string }
  | { kind: 'product'; sku: string }
  | { kind: 'delivery'; orderId: string }
  | { kind: 'receipt'; orderId: string }
  | { kind: 'invoice'; orderId: string; shipmentId?: string }
  | { kind: 'new-order' }
  | { kind: 'new-offer' }
  | { kind: 'new-customer' }
  | { kind: 'new-product' };

let pending: OpenRequest | null = null;
const listeners = new Set<() => void>();

function set(next: OpenRequest | null) {
  if (pending === next) return;
  pending = next;
  listeners.forEach((listener) => listener());
}

export const requestOpen = (request: OpenRequest): void => set(request);
/** An ordinary visit to a page drops a request nobody picked up. */
export const clearOpenRequest = (): void => set(null);

/** Lets a page with several tabs start on the one that will answer the request. */
export const isOpenRequested = (kind: OpenRequest['kind']): boolean => pending?.kind === kind;

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export function useOpenRequest<K extends OpenRequest['kind']>(
  kind: K,
  ready: boolean,
  handler: (request: Extract<OpenRequest, { kind: K }>) => void,
): void {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;
  const current = useSyncExternalStore(subscribe, () => pending, () => null);
  useEffect(() => {
    if (!ready || !current || current !== pending || current.kind !== kind) return;
    set(null);
    handlerRef.current(current as Extract<OpenRequest, { kind: K }>);
  }, [current, kind, ready]);
}
