import { CropRect, ScannerStatus } from './scannerTypes';
import { SCANNER_COPY } from './scannerCopy';

export interface CoverCropInput {
  videoWidth: number;
  videoHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  target: CropRect;
  paddingRatio?: number;
  digitalZoom?: number;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Maps a reticle in viewport pixels onto the source video under object-cover. */
export function computeObjectCoverCrop({
  videoWidth,
  videoHeight,
  viewportWidth,
  viewportHeight,
  target,
  paddingRatio = 0.25,
  digitalZoom = 1,
}: CoverCropInput): CropRect {
  if (!videoWidth || !videoHeight || !viewportWidth || !viewportHeight) {
    return { x: 0, y: 0, width: Math.max(1, videoWidth), height: Math.max(1, videoHeight) };
  }

  const zoom = Math.max(1, digitalZoom);
  const coverScale = Math.max(viewportWidth / videoWidth, viewportHeight / videoHeight);
  const renderedWidth = videoWidth * coverScale;
  const renderedHeight = videoHeight * coverScale;
  const coverOffsetX = (renderedWidth - viewportWidth) / 2;
  const coverOffsetY = (renderedHeight - viewportHeight) / 2;
  const centerX = viewportWidth / 2;
  const centerY = viewportHeight / 2;

  // Undo the preview's centered digital scale before undoing object-cover.
  const unzoomX = (target.x - centerX) / zoom + centerX;
  const unzoomY = (target.y - centerY) / zoom + centerY;
  const unzoomWidth = target.width / zoom;
  const unzoomHeight = target.height / zoom;

  let x = (unzoomX + coverOffsetX) / coverScale;
  let y = (unzoomY + coverOffsetY) / coverScale;
  let width = unzoomWidth / coverScale;
  let height = unzoomHeight / coverScale;

  x -= width * paddingRatio;
  y -= height * paddingRatio;
  width *= 1 + paddingRatio * 2;
  height *= 1 + paddingRatio * 2;

  const left = clamp(Math.floor(x), 0, Math.max(0, videoWidth - 1));
  const top = clamp(Math.floor(y), 0, Math.max(0, videoHeight - 1));
  const right = clamp(Math.ceil(x + width), left + 1, videoWidth);
  const bottom = clamp(Math.ceil(y + height), top + 1, videoHeight);

  return { x: left, y: top, width: right - left, height: bottom - top };
}

export function getAdaptiveDecodeInterval(durationMs: number): number {
  return Math.round(clamp(durationMs * 0.5 + 20, 40, 250));
}

export function isCurrentScannerSession(messageSessionId: number, activeSessionId: number): boolean {
  return messageSessionId === activeSessionId;
}

export interface CameraErrorInfo {
  status: Extract<ScannerStatus, 'permission-denied' | 'camera-busy' | 'camera-unavailable' | 'error'>;
  title: string;
  detail: string;
}

export function describeCameraError(error: unknown): CameraErrorInfo {
  const name = error instanceof DOMException ? error.name : (error as { name?: string } | null)?.name;

  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return {
      status: 'permission-denied',
      title: SCANNER_COPY.errors.permissionTitle,
      detail: SCANNER_COPY.errors.permissionDetail,
    };
  }
  if (name === 'NotReadableError' || name === 'AbortError') {
    return {
      status: 'camera-busy',
      title: SCANNER_COPY.errors.busyTitle,
      detail: SCANNER_COPY.errors.busyDetail,
    };
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return {
      status: 'camera-unavailable',
      title: SCANNER_COPY.errors.unavailableTitle,
      detail: SCANNER_COPY.errors.unavailableDetail,
    };
  }
  return {
    status: 'error',
    title: SCANNER_COPY.errors.genericTitle,
    detail: SCANNER_COPY.errors.genericDetail,
  };
}

export function getFrameDiagnostics(data: Uint8ClampedArray, width: number, height: number) {
  if (!data.length || !width || !height) return { brightness: 0, sharpness: 0 };

  const pixelCount = width * height;
  const sampleStep = Math.max(1, Math.floor(Math.sqrt(pixelCount / 12000)));
  let luminanceTotal = 0;
  let edgeTotal = 0;
  let samples = 0;

  for (let y = 0; y < height; y += sampleStep) {
    let previous = -1;
    for (let x = 0; x < width; x += sampleStep) {
      const index = (y * width + x) * 4;
      const luminance = data[index] * 0.299 + data[index + 1] * 0.587 + data[index + 2] * 0.114;
      luminanceTotal += luminance;
      if (previous >= 0) edgeTotal += Math.abs(luminance - previous);
      previous = luminance;
      samples += 1;
    }
  }

  return {
    brightness: Math.round(luminanceTotal / Math.max(1, samples)),
    sharpness: Math.round((edgeTotal / Math.max(1, samples)) * 10) / 10,
  };
}

/** Smallest side, in camera pixels, at which a label's code of 21 modules can be read. */
const READABLE_CODE_PX = 34;

/**
 * What to say while nothing is read. It stays quiet at first and asks only for something that will help:
 * to come closer when a code was found but is too small, never as a guess.
 */
export function getSearchGuidance({ missMs, brightness, sharpness, unreadSize }: {
  missMs: number;
  brightness: number;
  sharpness: number;
  /** Side of a code that was found but not read, in camera pixels. */
  unreadSize: number | null;
}): string {
  if (missMs < 1500) return SCANNER_COPY.readyGuidance;
  if (brightness < 58) return SCANNER_COPY.darkGuidance;
  if (unreadSize !== null && unreadSize < READABLE_CODE_PX) return SCANNER_COPY.closerGuidance;
  if (missMs > 3500 && sharpness < 5.5) return SCANNER_COPY.softGuidance;
  return SCANNER_COPY.readyGuidance;
}

/** Contrast stretch that preserves hard QR edges while helping faded thermal prints. */
export function normalizeQrContrast(image: ImageData): ImageData {
  const values: number[] = [];
  const stride = Math.max(4, Math.floor(image.data.length / 16000 / 4) * 4);
  for (let index = 0; index < image.data.length; index += stride) {
    values.push(
      image.data[index] * 0.299 + image.data[index + 1] * 0.587 + image.data[index + 2] * 0.114,
    );
  }
  values.sort((a, b) => a - b);
  const low = values[Math.floor(values.length * 0.04)] ?? 0;
  const high = values[Math.floor(values.length * 0.96)] ?? 255;
  if (high - low < 12) return image;

  const output = new Uint8ClampedArray(image.data.length);
  const scale = 255 / (high - low);
  for (let index = 0; index < image.data.length; index += 4) {
    const luminance = image.data[index] * 0.299 + image.data[index + 1] * 0.587 + image.data[index + 2] * 0.114;
    const normalized = clamp((luminance - low) * scale, 0, 255);
    output[index] = normalized;
    output[index + 1] = normalized;
    output[index + 2] = normalized;
    output[index + 3] = 255;
  }
  return new ImageData(output, image.width, image.height);
}

export interface ViewportMappingInput {
  videoWidth: number;
  videoHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  digitalZoom?: number;
}

/** Inverse of {@link computeObjectCoverCrop}: maps a source-video point onto the visible viewport. */
export function mapVideoPointToViewport(
  point: { x: number; y: number },
  { videoWidth, videoHeight, viewportWidth, viewportHeight, digitalZoom = 1 }: ViewportMappingInput,
): { x: number; y: number; scale: number } {
  const zoom = Math.max(1, digitalZoom);
  const coverScale = Math.max(viewportWidth / Math.max(1, videoWidth), viewportHeight / Math.max(1, videoHeight));
  const coverOffsetX = (videoWidth * coverScale - viewportWidth) / 2;
  const coverOffsetY = (videoHeight * coverScale - viewportHeight) / 2;
  const centerX = viewportWidth / 2;
  const centerY = viewportHeight / 2;
  const unzoomX = point.x * coverScale - coverOffsetX;
  const unzoomY = point.y * coverScale - coverOffsetY;
  return {
    x: (unzoomX - centerX) * zoom + centerX,
    y: (unzoomY - centerY) * zoom + centerY,
    scale: coverScale * zoom,
  };
}

export interface AimCandidate {
  text: string;
  /** Centre in viewport pixels. */
  x: number;
  y: number;
  /** Approximate side length in viewport pixels. */
  size: number;
}

/**
 * Picks the code the operator is actually pointing at: its centre must sit inside the
 * aim zone (a circle around the reticle centre), and the closest such code wins. Codes
 * that merely appear elsewhere in the frame — neighbouring labels — are ignored.
 */
export function pickAimedCandidate<T extends AimCandidate>(
  candidates: T[],
  aim: { x: number; y: number; radius: number },
): T | null {
  let best: T | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const candidate of candidates) {
    if (!candidate.text) continue;
    const distance = Math.hypot(candidate.x - aim.x, candidate.y - aim.y);
    if (distance <= aim.radius && distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return best;
}

export interface ScanLockState {
  /** Code currently held in the aim zone. */
  text: string | null;
  /** When the pass began. Null while the camera is still coming to rest on the code. */
  startedAt: number | null;
  lastSeenAt: number;
  hits: number;
  /** Where the code has just been, to tell a hand that trembles in place from a camera that is passing by. */
  trail: ReadonlyArray<{ x: number; y: number; at: number }>;
  /** Length of the running pass; shorter when the code has no neighbours. */
  passMs: number;
  /** Code that was just accepted; it must leave the aim zone before it can be accepted again. */
  releaseText: string | null;
  releaseSeenAt: number;
}

export const SCAN_LOCK_TIMING = {
  /** Length of the single pass, from the moment the camera rests on a code until it is accepted. */
  passMs: 260,
  /** Independent decodes of the same code before the pass begins. */
  minHits: 2,
  /** Decoders miss frames; a gap shorter than this keeps the code. Longer than the slowest decode and its pause. */
  graceMs: 700,
  /** Sightings must span this long before they say anything about movement… */
  trailMinMs: 100,
  /** …and older ones than this no longer count. */
  trailMaxMs: 450,
  /** Fastest drift that still counts as a resting hand, in code widths per second… */
  steadySizesPerSecond: 1,
  /** …and never stricter than this many pixels per second, for codes that look tiny on screen. */
  steadyMinPxPerSecond: 90,
  /** An accepted code must be out of the aim zone this long before it can be accepted again. */
  releaseMs: 1200,
} as const;

/** With a single code in view there is no wrong label to read, so a trembling hand gets much more room. */
export const SCAN_LOCK_TIMING_ALONE = {
  ...SCAN_LOCK_TIMING,
  passMs: 120,
  steadySizesPerSecond: 2.2,
  steadyMinPxPerSecond: 160,
};

type ScanLockTiming = { [Key in keyof typeof SCAN_LOCK_TIMING]: number };

/**
 * Net drift in pixels per second: the slope of a straight line through the sightings. Tremor swings
 * back and forth and cancels out; a camera on its way to something else does not.
 */
export function measureDrift(trail: ScanLockState['trail']): number {
  if (trail.length < 2) return 0;
  const mean = (pick: (point: { x: number; y: number; at: number }) => number) =>
    trail.reduce((total, point) => total + pick(point), 0) / trail.length;
  const at = mean((point) => point.at);
  const x = mean((point) => point.x);
  const y = mean((point) => point.y);
  const spread = trail.reduce((total, point) => total + (point.at - at) ** 2, 0);
  if (!spread) return 0;
  const slopeX = trail.reduce((total, point) => total + (point.at - at) * (point.x - x), 0) / spread;
  const slopeY = trail.reduce((total, point) => total + (point.at - at) * (point.y - y), 0) / spread;
  return Math.hypot(slopeX, slopeY) * 1000;
}

export const EMPTY_SCAN_LOCK: ScanLockState = {
  text: null,
  startedAt: null,
  lastSeenAt: 0,
  hits: 0,
  trail: [],
  passMs: SCAN_LOCK_TIMING.passMs,
  releaseText: null,
  releaseSeenAt: 0,
};

/** Lets go of the held code, but still remembers the one that was just accepted. */
export function dropScanLock(state: ScanLockState): ScanLockState {
  return state.text === null ? state : { ...EMPTY_SCAN_LOCK, releaseText: state.releaseText, releaseSeenAt: state.releaseSeenAt };
}

/** Drops a lock whose code has not been seen within the grace window. */
export function expireScanLock(state: ScanLockState, now: number, timing: ScanLockTiming = SCAN_LOCK_TIMING): ScanLockState {
  let next = state;
  if (next.text && now - next.lastSeenAt > timing.graceMs) next = dropScanLock(next);
  if (next.releaseText && now - next.releaseSeenAt > timing.releaseMs) {
    next = { ...next, releaseText: null, releaseSeenAt: 0 };
  }
  return next;
}

/**
 * Picks the aimed code with the current lock in mind, so labels lying side by side never flicker:
 * a running pass keeps its code while that is still in the aim zone, and a code that was just
 * accepted holds the aim until the camera has clearly moved to another one.
 */
export function pickLockedCandidate<T extends AimCandidate>(
  candidates: T[],
  aim: { x: number; y: number; radius: number },
  state: ScanLockState,
): T | null {
  const nearest = pickAimedCandidate(candidates, aim);
  if (state.text && state.startedAt !== null) {
    const held = pickAimedCandidate(
      candidates.filter((candidate) => candidate.text === state.text),
      { ...aim, radius: aim.radius * 1.25 },
    );
    if (held) return held;
  }
  if (nearest && state.releaseText && nearest.text !== state.releaseText) {
    const accepted = pickAimedCandidate(candidates.filter((candidate) => candidate.text === state.releaseText), aim);
    const distance = (candidate: AimCandidate) => Math.hypot(candidate.x - aim.x, candidate.y - aim.y);
    if (accepted && distance(accepted) - distance(nearest) < aim.radius * 0.25) return accepted;
  }
  return nearest;
}

/**
 * Feeds one aimed decode into the lock. While the camera is moving nothing starts; once it rests on a
 * code the pass begins and runs through exactly once — small hand movement never sends it back.
 */
export function observeScanLock(
  previous: ScanLockState,
  text: string,
  now: number,
  timing: ScanLockTiming = SCAN_LOCK_TIMING,
  point?: { x: number; y: number; size: number },
): ScanLockState {
  const state = expireScanLock(previous, now, timing);
  if (state.releaseText === text) return { ...dropScanLock(state), releaseSeenAt: now };

  const sighting = point ? [{ x: point.x, y: point.y, at: now }] : [];
  if (state.text !== text) {
    return { ...state, text, startedAt: null, lastSeenAt: now, hits: 1, trail: sighting };
  }

  const next = { ...state, lastSeenAt: now, hits: state.hits + 1 };
  if (state.startedAt !== null) return next;

  // Difficult prints are read rarely, so the previous sighting always counts, however old.
  const trail = [
    ...state.trail.filter((seen, index) => index === state.trail.length - 1 || now - seen.at <= timing.trailMaxMs),
    ...sighting,
  ];
  if (point && trail.length > 1) {
    if (now - trail[0].at < timing.trailMinMs) return { ...next, trail };
    if (measureDrift(trail) > Math.max(timing.steadyMinPxPerSecond, point.size * timing.steadySizesPerSecond)) {
      return { ...next, trail };
    }
  }
  return next.hits >= timing.minHits
    ? { ...next, trail, startedAt: now, passMs: timing.passMs }
    : { ...next, trail };
}

export function getScanLockProgress(state: ScanLockState, now: number): number {
  if (!state.text || state.startedAt === null) return 0;
  return clamp((now - state.startedAt) / state.passMs, 0, 1);
}

/** Hands over the code the moment its pass is complete, and blocks it until it leaves the aim zone. */
export function takeCompletedScan(
  state: ScanLockState,
  now: number,
): { state: ScanLockState; text: string | null } {
  if (!state.text || getScanLockProgress(state, now) < 1) return { state, text: null };
  return { state: { ...EMPTY_SCAN_LOCK, releaseText: state.text, releaseSeenAt: now }, text: state.text };
}
