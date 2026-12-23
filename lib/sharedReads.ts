/**
 * Lets callers that ask for exactly the same rows share one request.
 *
 * The rule that keeps this safe: a caller never receives rows whose read started before the call. Calls made
 * within a few milliseconds of each other share one read; a call made while a read is already running waits
 * for the next one, which everyone who asks in the meantime shares too. So a refresh after a save can never
 * return what was there before the save, and any number of requests costs at most two reads.
 */
const GATHER_MS = 15;
/** A read that hangs must not hold back the next one for longer than this. */
const MAX_WAIT_FOR_RUNNING_MS = 3000;

type Slot = { running: Promise<unknown> | null; next: Promise<unknown> | null };

const wait = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

export function createSharedReads(gatherMs = GATHER_MS, maxWaitMs = MAX_WAIT_FOR_RUNNING_MS) {
  const slots = new Map<string, Slot>();

  return function share<T>(key: string, read: () => Promise<T>): Promise<T> {
    let slot = slots.get(key);
    if (!slot) {
      slot = { running: null, next: null };
      slots.set(key, slot);
    }
    if (slot.next) return slot.next as Promise<T>;

    const current = slot;
    const previous = current.running;
    const next = (async () => {
      await wait(gatherMs);
      if (previous) await Promise.race([previous.catch(() => undefined), wait(maxWaitMs)]);
      // From here on the read has started: later callers must not join it.
      current.running = next;
      current.next = null;
      try {
        return await read();
      } finally {
        if (current.running === next) {
          current.running = null;
          if (!current.next) slots.delete(key);
        }
      }
    })();
    current.next = next;
    return next;
  };
}
