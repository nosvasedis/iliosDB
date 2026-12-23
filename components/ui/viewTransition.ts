import { flushSync } from 'react-dom';

type TransitionDocument = Document & { startViewTransition?: (update: () => void) => { finished: Promise<void>; ready: Promise<void> } };

/** The one name a photo carries while it travels between a list and the opened product. */
export const PHOTO_TRANSITION = 'ilios-photo';

/**
 * Runs a state change so that the photo grows out of where it was tapped, or returns there.
 * `from` is on screen before the change; `to` is looked up after it. Without support it just runs.
 */
export function morphPhoto(update: () => void, { from, to }: { from?: HTMLElement | null; to?: () => HTMLElement | null | undefined }) {
  const doc = document as TransitionDocument;
  if (!doc.startViewTransition || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    update();
    return;
  }
  if (from) from.style.viewTransitionName = PHOTO_TRANSITION;
  let target: HTMLElement | null | undefined;
  const transition = doc.startViewTransition(() => {
    if (from) from.style.viewTransitionName = '';
    flushSync(update);
    target = to?.();
    if (target) target.style.viewTransitionName = PHOTO_TRANSITION;
  });
  transition.ready.catch(() => undefined);
  transition.finished.catch(() => undefined).then(() => { if (target) target.style.viewTransitionName = ''; });
}
