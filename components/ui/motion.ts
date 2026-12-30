/**
 * How things move here, in one place. The same curves exist as `--ease-*` in index.css
 * (tests/ui/motionTokens.test.ts keeps the two equal), so CSS, Motion, dnd-kit and NumberFlow agree.
 */
type Curve = readonly [number, number, number, number];

export const EASE = {
  /** Something arrives: fast at first, then it settles. */
  settle: [0.22, 1, 0.36, 1],
  /** A marker travels from one choice to another. */
  glide: [0.3, 0.9, 0.3, 1],
  /** Something leaves: it does not linger. */
  leave: [0.4, 0, 1, 1],
} as const satisfies Record<string, Curve>;

/** Milliseconds. Leaving is always quicker than arriving. */
export const DURATION = { leave: 140, glide: 260, settle: 300, count: 480 } as const;

export const cssEase = (name: keyof typeof EASE): string => `cubic-bezier(${EASE[name].join(', ')})`;

/** The same values in the form Motion takes (seconds). */
export const transition = (name: keyof typeof EASE) => ({ duration: DURATION[name] / 1000, ease: [...EASE[name]] as [number, number, number, number] });

export const prefersStill = (): boolean =>
  typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
