import { useRef, type Dispatch, type SetStateAction } from 'react';

export interface PrintRequest { value: unknown; release: () => void }

/** A request to print, or nothing when its state is empty. Releasing it never touches a newer value in the same state. */
export function printRequest<T>(value: T, set: (value: any) => void, empty: unknown = null): PrintRequest[] {
  if (!value || (Array.isArray(value) && !value.length)) return [];
  return [{ value, release: () => (set as Dispatch<SetStateAction<unknown>>)(current => current === value ? empty : current) }];
}

export interface PrintRun { values: Set<unknown>; end: () => void }

/** One browser print at a time. Each owns exactly the requests it printed. */
export function createPrintRuns() {
  let active: PrintRun | null = null;
  return {
    /**
     * True when these requests should be prepared now. A request already handed to the browser is not printed again,
     * and an earlier print is released first, so that a newer one goes out alone.
     */
    ready(requests: PrintRequest[]): boolean {
      if (!requests.length) return false;
      if (!active) return true;
      if (requests.every(({ value }) => active!.values.has(value))) return false;
      const overlap = requests.some(({ value }) => active!.values.has(value));
      active.end();
      // Releasing changes the state, which asks again with the newer requests only.
      return !overlap;
    },
    /** Call when the page is handed to the browser. Ends once: on return to the window, after 30 seconds, or by a newer print. */
    begin(requests: PrintRequest[], onEnd: () => void) {
      active?.end();
      const run: PrintRun = {
        values: new Set(requests.map(({ value }) => value)),
        end: () => {
          if (active !== run) return;
          active = null;
          clearTimeout(timer);
          window.removeEventListener('focus', run.end);
          requests.forEach(({ release }) => release());
          onEnd();
        },
      };
      const timer = setTimeout(run.end, 30000);
      window.addEventListener('focus', run.end);
      active = run;
    },
  };
}

export function usePrintRuns() {
  const runs = useRef<ReturnType<typeof createPrintRuns> | null>(null);
  return runs.current ??= createPrintRuns();
}
