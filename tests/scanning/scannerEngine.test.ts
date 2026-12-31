import { describe, expect, it } from 'vitest';
import {
  EMPTY_SCAN_LOCK,
  SCAN_LOCK_TIMING,
  computeObjectCoverCrop,
  describeCameraError,
  expireScanLock,
  getAdaptiveDecodeInterval,
  getFrameDiagnostics,
  getScanLockProgress,
  getSearchGuidance,
  isCurrentScannerSession,
  mapVideoPointToViewport,
  observeScanLock,
  pickAimedCandidate,
  pickLockedCandidate,
  SCAN_LOCK_TIMING_ALONE,
  takeCompletedScan,
} from '../../features/scanning/scannerEngine';
import { SCANNER_COPY } from '../../features/scanning/scannerCopy';

describe('scanner crop geometry', () => {
  it('maps the visible reticle through object-cover and adds 25% padding', () => {
    const crop = computeObjectCoverCrop({
      videoWidth: 1920,
      videoHeight: 1080,
      viewportWidth: 1000,
      viewportHeight: 1000,
      target: { x: 350, y: 350, width: 300, height: 300 },
      paddingRatio: 0.25,
    });

    expect(crop.width).toBeCloseTo(486, -1);
    expect(crop.height).toBeCloseTo(486, -1);
    expect(crop.x + crop.width / 2).toBeCloseTo(960, 0);
    expect(crop.y + crop.height / 2).toBeCloseTo(540, 0);
  });

  it('uses the same centered region shown by digital preview zoom', () => {
    const normal = computeObjectCoverCrop({
      videoWidth: 1600,
      videoHeight: 1200,
      viewportWidth: 800,
      viewportHeight: 800,
      target: { x: 200, y: 200, width: 400, height: 400 },
      paddingRatio: 0,
      digitalZoom: 1,
    });
    const zoomed = computeObjectCoverCrop({
      videoWidth: 1600,
      videoHeight: 1200,
      viewportWidth: 800,
      viewportHeight: 800,
      target: { x: 200, y: 200, width: 400, height: 400 },
      paddingRatio: 0,
      digitalZoom: 2,
    });

    expect(Math.abs(zoomed.width - normal.width / 2)).toBeLessThanOrEqual(1);
    expect(Math.abs(zoomed.height - normal.height / 2)).toBeLessThanOrEqual(1);
    expect(zoomed.x + zoomed.width / 2).toBeCloseTo(normal.x + normal.width / 2, 0);
    expect(zoomed.y + zoomed.height / 2).toBeCloseTo(normal.y + normal.height / 2, 0);
  });
});

describe('scanner scheduling and acceptance', () => {
  it('adapts worker cadence within the 40–250 ms guardrails', () => {
    expect(getAdaptiveDecodeInterval(20)).toBe(40);
    expect(getAdaptiveDecodeInterval(100)).toBe(70);
    expect(getAdaptiveDecodeInterval(500)).toBe(250);
  });

  it('rejects a decoder response from an obsolete camera session', () => {
    expect(isCurrentScannerSession(7, 8)).toBe(false);
    expect(isCurrentScannerSession(8, 8)).toBe(true);
  });
});

describe('scanner diagnostics and camera errors', () => {
  it('detects dark frames and preserves useful edge information', () => {
    const data = new Uint8ClampedArray([
      0, 0, 0, 255, 20, 20, 20, 255,
      0, 0, 0, 255, 20, 20, 20, 255,
    ]);
    const result = getFrameDiagnostics(data, 2, 2);
    expect(result.brightness).toBe(10);
    expect(result.sharpness).toBeGreaterThan(0);
  });

  it.each([
    ['NotAllowedError', 'permission-denied'],
    ['NotReadableError', 'camera-busy'],
    ['NotFoundError', 'camera-unavailable'],
    ['UnknownError', 'error'],
  ])('maps %s to a useful scanner state', (name, expected) => {
    expect(describeCameraError({ name }).status).toBe(expected);
  });
});

describe('aim-and-hold scan gating', () => {
  it('maps a source-video point back onto the viewport it was cropped from', () => {
    const mapping = { videoWidth: 1920, videoHeight: 1080, viewportWidth: 1000, viewportHeight: 1000, digitalZoom: 1.5 };
    const crop = computeObjectCoverCrop({ ...mapping, target: { x: 400, y: 300, width: 100, height: 100 }, paddingRatio: 0 });
    const centre = mapVideoPointToViewport({ x: crop.x + crop.width / 2, y: crop.y + crop.height / 2 }, mapping);
    expect(centre.x).toBeCloseTo(450, -1);
    expect(centre.y).toBeCloseTo(350, -1);
  });

  it('ignores neighbouring labels and picks the code under the aim circle', () => {
    const aim = { x: 200, y: 200, radius: 60 };
    const candidates = [
      { text: 'LEFT', x: 90, y: 200, size: 50 },
      { text: 'AIMED', x: 215, y: 190, size: 50 },
      { text: 'EDGE', x: 250, y: 200, size: 50 },
    ];
    expect(pickAimedCandidate(candidates, aim)?.text).toBe('AIMED');
    expect(pickAimedCandidate([candidates[0]], aim)).toBeNull();
  });

  type Lock = typeof EMPTY_SCAN_LOCK;
  /** Decodes every `step` ms while the frame loop runs every 20 ms, like the live scanner. */
  const run = (from: number, until: number, see: (now: number) => { text: string; x: number } | null, state: Lock = EMPTY_SCAN_LOCK, step = 100) => {
    const accepted: Array<{ text: string; at: number }> = [];
    const progress: number[] = [];
    for (let now = from; now <= until; now += 20) {
      state = expireScanLock(state, now);
      const seen = (now - from) % step === 0 ? see(now) : null;
      if (seen) state = observeScanLock(state, seen.text, now, SCAN_LOCK_TIMING, { x: seen.x, y: 200, size: 100 });
      progress.push(getScanLockProgress(state, now));
      const taken = takeCompletedScan(state, now);
      state = taken.state;
      if (taken.text) accepted.push({ text: taken.text, at: now });
    }
    return { state, accepted, progress };
  };

  it('reads a resting code in one pass that never runs backwards, tremor included', () => {
    const { accepted, progress } = run(1_000, 1_600, (now) => ({ text: 'RN150P', x: 200 + ((now / 100) % 2) * 6 }));
    expect(accepted).toHaveLength(1);
    expect(accepted[0].at).toBeLessThanOrEqual(1_400);
    const pass = progress.slice(0, progress.indexOf(1) + 1);
    expect(pass).toEqual([...pass].sort((a, b) => a - b));
  });

  it('does not send a started pass back when the hand slips', () => {
    const { accepted } = run(1_000, 1_500, (now) => ({ text: 'RN150P', x: now < 1_200 ? 200 : 235 }));
    expect(accepted).toHaveLength(1);
    expect(accepted[0].at).toBeLessThanOrEqual(1_400);
  });

  it('reads difficult prints whose decodes are far apart', () => {
    const { accepted } = run(1_000, 2_500, () => ({ text: 'RN150P', x: 200 }), EMPTY_SCAN_LOCK, 600);
    expect(accepted).toHaveLength(1);
  });

  it('never reads a code that is only passing by, then reads it once the camera rests', () => {
    const { accepted } = run(1_000, 4_000, (now) => ({ text: 'RN150P', x: now < 3_000 ? 100 + (now - 1_000) * 0.12 : 340 }));
    expect(accepted).toHaveLength(1);
    expect(accepted[0].at).toBeGreaterThanOrEqual(3_000);
    expect(accepted[0].at).toBeLessThan(3_600);
  });

  it('adds a code once however long the camera stays on it, and again after it has left', () => {
    const { accepted } = run(1_000, 12_000, (now) => (now > 8_000 && now < 9_500 ? null : { text: 'RN150P', x: 200 }));
    expect(accepted).toHaveLength(2);
    expect(accepted[1].at).toBeGreaterThan(9_500);
  });

  it('reads different codes one after the other without a pause', () => {
    const codes = ['RN150P', 'BR220', 'DA050'];
    const { accepted } = run(1_000, 2_980, (now) => ({ text: codes[Math.min(2, Math.floor((now - 1_000) / 700))], x: 200 }));
    expect(accepted.map((item) => item.text)).toEqual(codes);
  });

  it('starts over when the aim slides onto a different code', () => {
    const { accepted } = run(1_000, 2_000, (now) => ({ text: now < 1_200 ? 'BR220' : 'RN150P', x: 200 }));
    expect(accepted.map((item) => item.text)).toEqual(['RN150P']);
  });

  describe('with a single code in view', () => {
    // A real shaking hand: about 8 swings a second, 60 px from end to end on a 100 px code.
    const tremor = (now: number) => Math.sin(now / 1000 * 2 * Math.PI * 8.3) * 30;
    const watch = (see: (now: number) => number, until = 3_000, step = 60) => {
      let state = EMPTY_SCAN_LOCK;
      for (let now = 1_000; now <= until; now += 20) {
        state = expireScanLock(state, now);
        if ((now - 1_000) % step === 0) {
          state = observeScanLock(state, 'RN150P', now, SCAN_LOCK_TIMING_ALONE, { x: see(now), y: 200, size: 100 });
        }
        const taken = takeCompletedScan(state, now);
        state = taken.state;
        if (taken.text) return now - 1_000;
      }
      return null;
    };

    it.each([40, 60, 80, 100, 140, 180, 220, 260])('reads it at once from a trembling hand (a decode every %i ms)', (step) => {
      const took = watch((now) => 200 + tremor(now), 3_000, step);
      expect(took).not.toBeNull();
      expect(took!).toBeLessThanOrEqual(900);
    });

    it('waits while the phone is sweeping, even when the hand trembles', () => {
      expect(watch((now) => (now - 1_000) * 0.45 + tremor(now) / 3, 2_000)).toBeNull();
    });
  });

  it('gives advice only when it helps', () => {
    const clear = { brightness: 140, sharpness: 12, unreadSize: null };
    expect(getSearchGuidance({ ...clear, missMs: 60_000 })).toBe(SCANNER_COPY.readyGuidance);
    expect(getSearchGuidance({ ...clear, missMs: 800, brightness: 20, unreadSize: 20 })).toBe(SCANNER_COPY.readyGuidance);
    expect(getSearchGuidance({ ...clear, missMs: 2_000, brightness: 20 })).toBe(SCANNER_COPY.darkGuidance);
    expect(getSearchGuidance({ ...clear, missMs: 2_000, unreadSize: 25 })).toBe(SCANNER_COPY.closerGuidance);
    expect(getSearchGuidance({ ...clear, missMs: 2_000, unreadSize: 120 })).toBe(SCANNER_COPY.readyGuidance);
    expect(getSearchGuidance({ ...clear, missMs: 4_000, sharpness: 2 })).toBe(SCANNER_COPY.softGuidance);
  });

  it('does not flicker between labels that lie side by side', () => {
    const aim = { x: 200, y: 200, radius: 80 };
    const [left, right] = [{ text: 'LEFT', x: 175, y: 200, size: 40 }, { text: 'RIGHT', x: 220, y: 200, size: 40 }];
    const running = { ...EMPTY_SCAN_LOCK, text: 'LEFT', startedAt: 1_000, lastSeenAt: 1_000, hits: 2 };
    expect(pickLockedCandidate([left, right], aim, running)?.text).toBe('LEFT');
    const accepted = { ...EMPTY_SCAN_LOCK, releaseText: 'LEFT', releaseSeenAt: 1_000 };
    expect(pickLockedCandidate([left, right], aim, accepted)?.text).toBe('LEFT');
    const movedAway = [{ ...left, x: 145 }, { ...right, x: 200 }];
    expect(pickLockedCandidate(movedAway, aim, accepted)?.text).toBe('RIGHT');
  });
});
