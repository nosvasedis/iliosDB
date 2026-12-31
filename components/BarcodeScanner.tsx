import ProductPhoto, { useProductPhotoOpen } from './products/ProductPhoto';
import Spinner from './ui/Spinner';
import { Button } from './ui/kit';
import { formatDecimal, formatNumber } from '../utils/numberFormat';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { Product } from '../types';
import { AlertTriangle, CameraOff, Check, Flashlight, ImagePlus, RefreshCw, SwitchCamera, X } from 'lucide-react';
import {
    EMPTY_SCAN_LOCK,
    computeObjectCoverCrop,
    describeCameraError,
    dropScanLock,
    expireScanLock,
    getAdaptiveDecodeInterval,
    getScanLockProgress,
    getSearchGuidance,
    isCurrentScannerSession,
    mapVideoPointToViewport,
    observeScanLock,
    pickLockedCandidate,
    SCAN_LOCK_TIMING,
    SCAN_LOCK_TIMING_ALONE,
    takeCompletedScan,
    type AimCandidate,
    type ScanLockState,
} from '../features/scanning/scannerEngine';
import {
    DecoderWorkerResponse,
    QrCandidate,
    ScanFeedback,
    ScannerCapabilities,
    ScannerStatus,
} from '../features/scanning/scannerTypes';
import { SCANNER_COPY, SCANNER_STATUS_COPY } from '../features/scanning/scannerCopy';
import { findProductByScannedCode } from '../utils/pricingEngine';
import { useEscapeToClose } from '../hooks/useEscapeToClose';
import SkuColorizedText from './SkuColorizedText';

interface Props {
    /** May answer with what happened to the code; the scanner then shows it instead of a plain «read». */
    onScan: (result: string) => ScanFeedback | void | Promise<void>;
    onClose: () => void;
    /** Stays open and reads code after code until the user closes it. */
    continuous?: boolean;
    products?: Product[];
}

interface BarcodeDetectorResult {
    rawValue?: string;
    boundingBox?: DOMRectReadOnly;
    cornerPoints?: ReadonlyArray<{ x: number; y: number }>;
}

interface BarcodeDetectorInstance {
    detect(source: HTMLVideoElement): Promise<BarcodeDetectorResult[]>;
}

interface BarcodeDetectorConstructor {
    new(options: { formats: string[] }): BarcodeDetectorInstance;
    getSupportedFormats(): Promise<string[]>;
}

type VideoWithFrameCallback = HTMLVideoElement & {
    requestVideoFrameCallback?: (callback: (now: number) => void) => number;
    cancelVideoFrameCallback?: (handle: number) => void;
};

interface LensSettings {
    zoom?: number;
    torch?: boolean;
    focusMode?: string;
}

/**
 * Each request replaces the one before it, so asking only for the torch may give up the zoom.
 * Everything already set is therefore sent again with every change, and kept only if it was accepted.
 */
async function adjustLens(track: MediaStreamTrack, current: { current: LensSettings }, change: LensSettings) {
    const next = { ...current.current, ...change };
    await track.applyConstraints({ advanced: [next as MediaTrackConstraintSet] });
    current.current = next;
}

/** Maps decoder pixels of a captured crop back onto source-video pixels. */
interface CaptureTransform {
    x: number;
    y: number;
    scale: number;
}

const EMPTY_CAPABILITIES: ScannerCapabilities = {
    torch: false,
    zoom: null,
    continuousFocus: false,
    tapToFocus: false,
};

/** A code is read only when its centre is this close to the middle of the frame, as a share of the frame's side. */
const AIM_RADIUS_RATIO = 0.34;
/** Anywhere in the frame, when it is the only code in view. */
const AIM_RADIUS_RATIO_ALONE = 0.5;
/** Neighbouring labels seen this recently still ask for careful aim. */
const NEIGHBOUR_MEMORY_MS = 2500;
/** Lens zoom to start with. Small labels are read from a distance where the camera can still focus. */
const START_LENS_ZOOM = 2;
/** The same idea where the lens cannot zoom: the preview is enlarged instead. */
const START_DIGITAL_ZOOM = 1.5;
const ROUND_BUTTON = 'grid h-12 w-12 shrink-0 place-items-center rounded-full bg-black/55 text-white transition-colors outline-hidden focus-visible:ring-2 focus-visible:ring-white';
const ZOOM_PRESETS = [1, 1.5, 2, 3];
/** How long the tick stays up after a code is read. The next code can be read meanwhile. */
const SUCCESS_VISIBLE_MS = 700;
/** A single-shot scanner stays this long after handing the code over, so the result can be seen. */
const CLOSE_DELAY_MS = 280;
const MAX_CAMERA_RETRIES = 2;
const MAX_WORKER_RESTARTS = 2;

function nativeResultToCandidate(result: BarcodeDetectorResult): QrCandidate | null {
    const text = result.rawValue?.trim() ?? '';
    if (!text) return null;
    const corners = result.cornerPoints;
    if (corners && corners.length >= 4) {
        const x = corners.reduce((total, point) => total + point.x, 0) / corners.length;
        const y = corners.reduce((total, point) => total + point.y, 0) / corners.length;
        const size = (
            Math.hypot(corners[1].x - corners[0].x, corners[1].y - corners[0].y)
            + Math.hypot(corners[3].x - corners[0].x, corners[3].y - corners[0].y)
        ) / 2;
        return { text, x, y, size };
    }
    const box = result.boundingBox;
    if (box && box.width > 0) {
        return { text, x: box.x + box.width / 2, y: box.y + box.height / 2, size: (box.width + box.height) / 2 };
    }
    // Without a position we cannot tell which neighbouring label it is; the ROI worker covers it.
    return null;
}

export default function BarcodeScanner({ onScan, onClose, continuous = false, products }: Props) {
    const productPhotoOpen = useProductPhotoOpen();
    const productPhotoOpenRef = useRef(false);
    productPhotoOpenRef.current = productPhotoOpen;
    const videoRef = useRef<HTMLVideoElement>(null);
    const viewportRef = useRef<HTMLDivElement>(null);
    const reticleRef = useRef<HTMLDivElement>(null);
    const lockRingRef = useRef<SVGRectElement>(null);
    const targetBoxRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const streamRef = useRef<MediaStream | null>(null);
    const trackRef = useRef<MediaStreamTrack | null>(null);
    const workerRef = useRef<Worker | null>(null);
    const workerReadyRef = useRef(false);
    const workerInFlightRef = useRef(false);
    const nativeDetectorRef = useRef<BarcodeDetectorInstance | null>(null);
    const nativeInFlightRef = useRef(false);
    const nativeLastAttemptRef = useRef(0);
    const nextWorkerAttemptRef = useRef(0);
    const workerIntervalRef = useRef(140);
    const frameCallbackRef = useRef<number | null>(null);
    const fallbackTimerRef = useRef<number | null>(null);
    const successTimerRef = useRef<number | null>(null);
    const photoRetryTimerRef = useRef<number | null>(null);
    const sessionRef = useRef(0);
    const requestRef = useRef(0);
    const captureTransformsRef = useRef(new Map<number, CaptureTransform>());
    const attemptRef = useRef(0);
    const startedAtRef = useRef(0);
    const pauseUntilRef = useRef(0);
    /** A single-shot scanner has handed its code over; nothing more may be read. */
    const finishedRef = useRef(false);
    /** The worker mode that last read the current code; repeated while the code is held. */
    const enhancedHitRef = useRef(false);
    const workerSentAtRef = useRef(0);
    const workerRestartsRef = useRef(0);
    /** Set to the reason once the decoder is given up and the phone has none of its own. */
    const workerFailureRef = useRef<string | null>(null);
    const workerRestartTimerRef = useRef<number | null>(null);
    const cameraRetriesRef = useRef(0);
    const cameraRetryTimerRef = useRef<number | null>(null);
    const refocusTimerRef = useRef<number | null>(null);
    /** The frame loop should be running; the watchdog revives it when frames stop. */
    const loopActiveRef = useRef(false);
    const lastFrameAtRef = useRef(0);
    const photoBusyRef = useRef(false);
    const startCameraRef = useRef<(deviceId?: string) => Promise<void>>(async () => undefined);
    const lockRef = useRef<ScanLockState>(EMPTY_SCAN_LOCK);
    const lockingTextRef = useRef<string | null>(null);
    const offTargetUntilRef = useRef(0);
    const neighboursUntilRef = useRef(0);
    /** When a code was last read, to tell a short gap from a search that needs advice. */
    const lastCandidateAtRef = useRef(0);
    const digitalZoomRef = useRef(START_DIGITAL_ZOOM);
    const audioContextRef = useRef<AudioContext | null>(null);
    const onScanRef = useRef(onScan);
    const onCloseRef = useRef(onClose);
    const continuousRef = useRef(continuous);
    const activeCameraIdRef = useRef('');
    const wantsCameraRef = useRef(false);
    const scheduleFrameRef = useRef<(sessionId: number) => void>(() => undefined);

    const [status, setStatus] = useState<ScannerStatus>('opening');
    const [errorDetail, setErrorDetail] = useState('');
    const [lastScan, setLastScan] = useState('');
    const [scanCount, setScanCount] = useState(0);
    const [scanSequence, setScanSequence] = useState(0);
    const [feedback, setFeedback] = useState<ScanFeedback | null>(null);
    const [lockingText, setLockingText] = useState<string | null>(null);
    const [guidance, setGuidance] = useState<string>(SCANNER_COPY.initialGuidance);
    const [capabilities, setCapabilities] = useState<ScannerCapabilities>(EMPTY_CAPABILITIES);
    const [torchOn, setTorchOn] = useState(false);
    /** Everything asked of the lens so far. */
    const lensRef = useRef<LensSettings>({});
    const [zoom, setZoom] = useState(START_DIGITAL_ZOOM);
    const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
    const [activeCameraId, setActiveCameraId] = useState('');
    const [workerGeneration, setWorkerGeneration] = useState(0);

    useEffect(() => {
        onScanRef.current = onScan;
        onCloseRef.current = onClose;
        continuousRef.current = continuous;
    }, [onScan, onClose, continuous]);

    useEffect(() => {
        digitalZoomRef.current = capabilities.zoom ? 1 : zoom;
    }, [capabilities.zoom, zoom]);

    const stopFrameLoop = useCallback(() => {
        const video = videoRef.current as VideoWithFrameCallback | null;
        if (frameCallbackRef.current !== null && video?.cancelVideoFrameCallback) {
            video.cancelVideoFrameCallback(frameCallbackRef.current);
        }
        if (fallbackTimerRef.current !== null) window.clearTimeout(fallbackTimerRef.current);
        frameCallbackRef.current = null;
        fallbackTimerRef.current = null;
        loopActiveRef.current = false;
    }, []);

    /** Writes lock progress straight to the DOM so the ring animates at frame rate without re-rendering. */
    const paintLock = useCallback((progress: number) => {
        const ring = lockRingRef.current;
        if (ring) {
            ring.style.strokeDashoffset = String(100 - progress * 100);
            ring.style.opacity = progress > 0 ? '1' : '0';
        }
    }, []);

    const setLockTarget = useCallback((text: string | null) => {
        if (lockingTextRef.current === text) return;
        lockingTextRef.current = text;
        setLockingText(text);
        if (!text) {
            paintLock(0);
            targetBoxRef.current?.style.setProperty('opacity', '0');
        }
    }, [paintLock]);

    const resetLock = useCallback(() => {
        lockRef.current = EMPTY_SCAN_LOCK;
        setLockTarget(null);
    }, [setLockTarget]);

    const stopCamera = useCallback(() => {
        stopFrameLoop();
        if (cameraRetryTimerRef.current !== null) window.clearTimeout(cameraRetryTimerRef.current);
        if (refocusTimerRef.current !== null) window.clearTimeout(refocusTimerRef.current);
        cameraRetryTimerRef.current = null;
        refocusTimerRef.current = null;
        streamRef.current?.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        trackRef.current = null;
        if (videoRef.current) videoRef.current.srcObject = null;
        setTorchOn(false);
        resetLock();
    }, [resetLock, stopFrameLoop]);

    const closeScanner = useCallback(() => {
        sessionRef.current += 1;
        wantsCameraRef.current = false;
        stopCamera();
        onCloseRef.current();
    }, [stopCamera]);

    useEscapeToClose(closeScanner);

    /** Phones only allow sound after a touch, so this runs when the scanner opens and on every touch. */
    const prepareAudio = useCallback(() => {
        try {
            const AudioContextConstructor = window.AudioContext || (window as typeof window & {
                webkitAudioContext?: typeof AudioContext;
            }).webkitAudioContext;
            if (!AudioContextConstructor) return null;
            const context = audioContextRef.current && audioContextRef.current.state !== 'closed'
                ? audioContextRef.current
                : new AudioContextConstructor();
            audioContextRef.current = context;
            if (context.state !== 'running') void context.resume().catch(() => undefined);
            return context;
        } catch {
            return null;
        }
    }, []);

    const playFeedback = useCallback((ok: boolean) => {
        // Feedback is deliberately best-effort; decoding must never depend on audio or vibration.
        try {
            if ('vibrate' in navigator) navigator.vibrate(ok ? 60 : [80, 60, 80]);
            const context = prepareAudio();
            if (!context || context.state !== 'running') return;
            const oscillator = context.createOscillator();
            const gain = context.createGain();
            oscillator.connect(gain);
            gain.connect(context.destination);
            oscillator.type = ok ? 'sine' : 'square';
            oscillator.frequency.setValueAtTime(ok ? 1050 : 240, context.currentTime);
            oscillator.frequency.exponentialRampToValueAtTime(ok ? 1650 : 180, context.currentTime + (ok ? 0.09 : 0.2));
            gain.gain.setValueAtTime(ok ? 0.07 : 0.04, context.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + (ok ? 0.16 : 0.28));
            oscillator.start();
            oscillator.stop(context.currentTime + (ok ? 0.18 : 0.3));
        } catch { /* see above */ }
    }, [prepareAudio]);

    /** Hands the code over at once; everything after that is only what the user sees and hears. */
    const acceptResult = useCallback((rawValue: string) => {
        const text = rawValue.trim();
        if (!text || finishedRef.current) return;
        const single = !continuousRef.current;
        if (single) {
            finishedRef.current = true;
            wantsCameraRef.current = false;
        }

        const answer = onScanRef.current(text);
        const result = answer && 'ok' in answer ? answer : null;
        const ok = result?.ok ?? true;
        playFeedback(ok);
        setLockTarget(null);
        setLastScan(text);
        setFeedback(result);
        setScanSequence((sequence) => sequence + 1);
        if (ok) setScanCount((count) => count + 1);
        setStatus(ok ? 'success' : 'ready');
        setGuidance(ok ? SCANNER_COPY.capturedGuidance : SCANNER_COPY.nextGuidance);

        if (successTimerRef.current !== null) window.clearTimeout(successTimerRef.current);
        successTimerRef.current = window.setTimeout(() => {
            if (single) {
                closeScanner();
                return;
            }
            setStatus((current) => current === 'success' ? 'ready' : current);
            setGuidance(SCANNER_COPY.nextGuidance);
        }, single ? CLOSE_DELAY_MS : SUCCESS_VISIBLE_MS);
    }, [closeScanner, playFeedback, setLockTarget]);

    /**
     * Single gate for every live decode. Only the code centred in the frame is considered, and its
     * one pass starts when the camera rests on it — sweeping the phone across a tray of
     * neighbouring labels never fires on the wrong piece.
     */
    const handleLiveCandidates = useCallback((videoCandidates: QrCandidate[], now: number, unreadCount = 0) => {
        const video = videoRef.current;
        const viewport = viewportRef.current;
        const reticle = reticleRef.current;
        if (!video || !viewport || !reticle || !videoCandidates.length) return;
        if (now < pauseUntilRef.current || finishedRef.current || productPhotoOpenRef.current) return;

        lastCandidateAtRef.current = now;
        if (videoCandidates.length + unreadCount > 1) neighboursUntilRef.current = now + NEIGHBOUR_MEMORY_MS;
        const alone = now > neighboursUntilRef.current;

        const viewportBounds = viewport.getBoundingClientRect();
        const reticleBounds = reticle.getBoundingClientRect();
        const mapping = {
            videoWidth: video.videoWidth,
            videoHeight: video.videoHeight,
            viewportWidth: viewportBounds.width,
            viewportHeight: viewportBounds.height,
            digitalZoom: digitalZoomRef.current,
        };
        const candidates: AimCandidate[] = videoCandidates.map((candidate) => {
            const point = mapVideoPointToViewport(candidate, mapping);
            return { text: candidate.text, x: point.x, y: point.y, size: candidate.size * point.scale };
        });
        const aim = {
            x: reticleBounds.left - viewportBounds.left + reticleBounds.width / 2,
            y: reticleBounds.top - viewportBounds.top + reticleBounds.height / 2,
            radius: reticleBounds.width * (alone ? AIM_RADIUS_RATIO_ALONE : AIM_RADIUS_RATIO),
        };
        const aimed = pickLockedCandidate(candidates, aim, lockRef.current);
        if (!aimed) {
            // The held code is still in view but no longer aimed at: the user moved on.
            const held = lockRef.current.text;
            if (held && candidates.some((candidate) => candidate.text === held)) {
                lockRef.current = dropScanLock(lockRef.current);
                setLockTarget(null);
                setGuidance(SCANNER_COPY.readyGuidance);
            }
            if (!lockRef.current.text && now > offTargetUntilRef.current) {
                offTargetUntilRef.current = now + 1600;
                setGuidance(SCANNER_COPY.offTargetGuidance);
            }
            return;
        }

        lockRef.current = observeScanLock(
            lockRef.current,
            aimed.text,
            now,
            alone ? SCAN_LOCK_TIMING_ALONE : SCAN_LOCK_TIMING,
            aimed,
        );
        if (!lockRef.current.text) return;

        const box = targetBoxRef.current;
        if (box) {
            const side = Math.max(48, aimed.size * 1.18);
            box.style.width = `${side}px`;
            box.style.height = `${side}px`;
            box.style.transform = `translate3d(${aimed.x - side / 2}px, ${aimed.y - side / 2}px, 0)`;
            box.style.opacity = '1';
        }
        if (lockingTextRef.current !== aimed.text) {
            setGuidance(SCANNER_COPY.lockingGuidance);
            // A new code is already on its way in; the tick of the previous one makes room.
            setStatus((current) => current === 'success' ? 'ready' : current);
        }
        setLockTarget(aimed.text);
    }, [setLockTarget]);

    const captureCameraFrame = useCallback((fullFrame: boolean): { image: ImageData; transform: CaptureTransform } | null => {
        const video = videoRef.current;
        const viewport = viewportRef.current;
        const reticle = reticleRef.current;
        if (!video || !viewport || !reticle || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return null;
        if (!video.videoWidth || !video.videoHeight) return null;

        const viewportBounds = viewport.getBoundingClientRect();
        const reticleBounds = reticle.getBoundingClientRect();
        const digitalZoom = capabilities.zoom ? 1 : zoom;
        const source = fullFrame
            ? { x: 0, y: 0, width: video.videoWidth, height: video.videoHeight }
            : computeObjectCoverCrop({
                videoWidth: video.videoWidth,
                videoHeight: video.videoHeight,
                viewportWidth: viewportBounds.width,
                viewportHeight: viewportBounds.height,
                target: {
                    x: reticleBounds.left - viewportBounds.left,
                    y: reticleBounds.top - viewportBounds.top,
                    width: reticleBounds.width,
                    height: reticleBounds.height,
                },
                paddingRatio: 0.25,
                digitalZoom,
            });

        // ROI remains native-resolution. Only the occasional whole-frame safety pass is capped.
        const scale = fullFrame ? Math.min(1, 1600 / Math.max(source.width, source.height)) : 1;
        const outputWidth = Math.max(1, Math.round(source.width * scale));
        const outputHeight = Math.max(1, Math.round(source.height * scale));
        const canvas = canvasRef.current ?? document.createElement('canvas');
        canvasRef.current = canvas;
        canvas.width = outputWidth;
        canvas.height = outputHeight;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) return null;
        context.drawImage(
            video,
            source.x,
            source.y,
            source.width,
            source.height,
            0,
            0,
            outputWidth,
            outputHeight,
        );
        return {
            image: context.getImageData(0, 0, outputWidth, outputHeight),
            transform: { x: source.x, y: source.y, scale: outputWidth / source.width },
        };
    }, [capabilities.zoom, zoom]);

    const dispatchFrameToWorker = useCallback((now: number) => {
        if (!workerReadyRef.current || workerInFlightRef.current || now < nextWorkerAttemptRef.current) return;
        if (now < pauseUntilRef.current) return;

        attemptRef.current += 1;
        // While a code is held, repeat exactly what read it instead of trying the other modes.
        const holding = lockRef.current.text !== null;
        const fullFrame = !holding && attemptRef.current % 5 === 0;
        const capture = captureCameraFrame(fullFrame);
        if (!capture || !workerRef.current) return;
        const { image, transform } = capture;

        const enhanced = holding
            ? enhancedHitRef.current
            : attemptRef.current % 2 === 0;
        const requestId = ++requestRef.current;
        captureTransformsRef.current.set(requestId, transform);
        workerInFlightRef.current = true;
        workerSentAtRef.current = now;
        workerRef.current.postMessage({
            type: 'decode',
            sessionId: sessionRef.current,
            requestId,
            width: image.width,
            height: image.height,
            rgba: image.data.buffer,
            enhanced,
            fullFrame,
            source: 'camera',
        }, [image.data.buffer]);
    }, [captureCameraFrame]);

    const processVideoFrame = useCallback((now: number, sessionId: number) => {
        if (sessionId !== sessionRef.current || !trackRef.current || trackRef.current.readyState !== 'live') return;
        scheduleFrameRef.current(sessionId);
        lastFrameAtRef.current = performance.now();
        cameraRetriesRef.current = 0;
        if (finishedRef.current) return;
        if (productPhotoOpenRef.current) {
            // Nothing is read behind a photo, and the code still in front of the camera is not new afterwards.
            lockRef.current = { ...dropScanLock(lockRef.current), releaseSeenAt: now };
            setLockTarget(null);
            return;
        }

        const completed = takeCompletedScan(expireScanLock(lockRef.current, now), now);
        const lock = completed.state;
        lockRef.current = lock;
        if (completed.text) {
            acceptResult(completed.text);
            if (finishedRef.current) return;
        } else if (lock.text) {
            paintLock(getScanLockProgress(lock, now));
        } else if (lockingTextRef.current) {
            setLockTarget(null);
            setGuidance(SCANNER_COPY.readyGuidance);
        }

        const video = videoRef.current;
        const detector = nativeDetectorRef.current;
        if (
            detector &&
            video &&
            !nativeInFlightRef.current &&
            now >= pauseUntilRef.current &&
            now - nativeLastAttemptRef.current >= 60
        ) {
            nativeLastAttemptRef.current = now;
            nativeInFlightRef.current = true;
            detector.detect(video)
                .then((results) => {
                    if (sessionId !== sessionRef.current) return;
                    const candidates = results
                        .map(nativeResultToCandidate)
                        .filter((candidate): candidate is QrCandidate => candidate !== null);
                    handleLiveCandidates(candidates, performance.now());
                })
                .catch(() => undefined)
                .finally(() => { nativeInFlightRef.current = false; });
        }

        dispatchFrameToWorker(now);
    }, [acceptResult, dispatchFrameToWorker, handleLiveCandidates, paintLock, setLockTarget]);

    useEffect(() => {
        scheduleFrameRef.current = (sessionId: number) => {
            const video = videoRef.current as VideoWithFrameCallback | null;
            if (!video || sessionId !== sessionRef.current) return;
            if (video.requestVideoFrameCallback) {
                frameCallbackRef.current = video.requestVideoFrameCallback((now) => processVideoFrame(now, sessionId));
            } else {
                fallbackTimerRef.current = window.setTimeout(
                    () => processVideoFrame(performance.now(), sessionId),
                    100,
                );
            }
        };
    }, [processVideoFrame]);

    const initializeCapabilities = useCallback(async (track: MediaStreamTrack, sessionId: number) => {
        const getCapabilities = (track as MediaStreamTrack & { getCapabilities?: () => Record<string, unknown> }).getCapabilities;
        const raw = getCapabilities ? getCapabilities.call(track) as Record<string, any> : {};
        const focusModes = Array.isArray(raw.focusMode) ? raw.focusMode as string[] : [];
        const zoomCapability = raw.zoom && typeof raw.zoom.min === 'number'
            ? {
                min: raw.zoom.min as number,
                max: raw.zoom.max as number,
                step: Math.max(raw.zoom.step as number || 0.1, 0.05),
            }
            : null;
        const nextCapabilities: ScannerCapabilities = {
            torch: Boolean(raw.torch),
            zoom: zoomCapability,
            continuousFocus: focusModes.includes('continuous'),
            tapToFocus: focusModes.includes('single-shot') || Boolean(raw.pointsOfInterest),
        };
        // Until the lens really zooms, the preview keeps its digital zoom.
        setCapabilities({ ...nextCapabilities, zoom: null });

        if (nextCapabilities.continuousFocus) {
            try {
                await adjustLens(track, lensRef, { focusMode: 'continuous' });
            } catch { /* Capability reports are advisory on some Android devices. */ }
        }

        if (zoomCapability) {
            const startZoom = Math.min(zoomCapability.max, Math.max(zoomCapability.min, START_LENS_ZOOM));
            try {
                if (sessionId !== sessionRef.current) return;
                await adjustLens(track, lensRef, { zoom: startZoom });
                if (sessionId !== sessionRef.current) return;
                setCapabilities(nextCapabilities);
                setZoom(startZoom);
            } catch {
                // The preview keeps its own digital zoom.
            }
        }
    }, []);

    const startCamera = useCallback(async (deviceId?: string) => {
        const sessionId = ++sessionRef.current;
        stopCamera();
        wantsCameraRef.current = true;
        photoBusyRef.current = false;
        pauseUntilRef.current = 0;
        attemptRef.current = 0;
        captureTransformsRef.current.clear();
        setCapabilities(EMPTY_CAPABILITIES);
        lensRef.current = {};
        setZoom(START_DIGITAL_ZOOM);
        setErrorDetail('');
        setStatus('opening');
        setGuidance(SCANNER_COPY.startingGuidance);

        if (!navigator.mediaDevices?.getUserMedia) {
            wantsCameraRef.current = false;
            setStatus('camera-unavailable');
            setErrorDetail(SCANNER_COPY.cameraUnsupported);
            return;
        }

        const preferred: MediaStreamConstraints = {
            audio: false,
            video: deviceId
                ? {
                    deviceId: { exact: deviceId },
                    width: { ideal: 1920 },
                    height: { ideal: 1440 },
                    frameRate: { ideal: 30, max: 30 },
                }
                : {
                    facingMode: { ideal: 'environment' },
                    width: { ideal: 1920 },
                    height: { ideal: 1440 },
                    frameRate: { ideal: 30, max: 30 },
                },
        };

        let stream: MediaStream;
        try {
            try {
                stream = await navigator.mediaDevices.getUserMedia(preferred);
            } catch (error) {
                if ((error as { name?: string })?.name !== 'OverconstrainedError') throw error;
                stream = await navigator.mediaDevices.getUserMedia({
                    audio: false,
                    video: deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: 'environment' } },
                });
            }

            if (sessionId !== sessionRef.current) {
                stream.getTracks().forEach((track) => track.stop());
                return;
            }
            const video = videoRef.current;
            if (!video) throw new Error('Scanner view is not mounted.');
            streamRef.current = stream;
            trackRef.current = stream.getVideoTracks()[0] ?? null;
            video.srcObject = stream;
            if (video.readyState < HTMLMediaElement.HAVE_METADATA) {
                await new Promise<void>((resolve, reject) => {
                    const handleMetadata = () => {
                        window.clearTimeout(timeout);
                        resolve();
                    };
                    const timeout = window.setTimeout(() => {
                        video.removeEventListener('loadedmetadata', handleMetadata);
                        reject(new Error('Camera metadata timed out.'));
                    }, 5000);
                    video.addEventListener('loadedmetadata', handleMetadata, { once: true });
                });
            }
            if (sessionId !== sessionRef.current) return;
            await video.play();
            if (sessionId !== sessionRef.current) return;
            const track = trackRef.current;
            if (!track) throw new Error('Camera returned no video track.');
            // Another app, a call or the system can take the camera away; take it back.
            track.addEventListener('ended', () => {
                if (sessionId === sessionRef.current && wantsCameraRef.current && document.visibilityState === 'visible') {
                    void startCameraRef.current(activeCameraIdRef.current || undefined);
                }
            });

            // Read from the first frame; focus, zoom and torch are set up alongside.
            startedAtRef.current = performance.now();
            lastFrameAtRef.current = startedAtRef.current;
            lastCandidateAtRef.current = startedAtRef.current;
            neighboursUntilRef.current = 0;
            nextWorkerAttemptRef.current = startedAtRef.current;
            loopActiveRef.current = true;
            if (workerFailureRef.current && !nativeDetectorRef.current) {
                setErrorDetail(workerFailureRef.current);
                setStatus('error');
            } else {
                setStatus(workerReadyRef.current || nativeDetectorRef.current ? 'ready' : 'warming');
            }
            setGuidance(SCANNER_COPY.readyGuidance);
            scheduleFrameRef.current(sessionId);

            const resolvedCameraId = track.getSettings().deviceId ?? deviceId ?? '';
            activeCameraIdRef.current = resolvedCameraId;
            setActiveCameraId(resolvedCameraId);
            void initializeCapabilities(track, sessionId).catch(() => undefined);
            void navigator.mediaDevices.enumerateDevices()
                .then((devices) => {
                    if (sessionId === sessionRef.current) setCameras(devices.filter((item) => item.kind === 'videoinput'));
                })
                .catch(() => undefined);
        } catch (error) {
            if (sessionId !== sessionRef.current) return;
            stopCamera();
            const info = describeCameraError(error);
            // A camera that was just released, or was slow to wake, usually opens on the next try.
            if ((info.status === 'camera-busy' || info.status === 'error') && cameraRetriesRef.current < MAX_CAMERA_RETRIES) {
                cameraRetriesRef.current += 1;
                cameraRetryTimerRef.current = window.setTimeout(
                    () => void startCameraRef.current(deviceId),
                    400 * cameraRetriesRef.current,
                );
                return;
            }
            wantsCameraRef.current = false;
            setStatus(info.status);
            setErrorDetail(info.detail);
        }
    }, [initializeCapabilities, stopCamera]);

    useEffect(() => {
        startCameraRef.current = startCamera;
    }, [startCamera]);

    const failPhoto = useCallback((detail: string) => {
        photoBusyRef.current = false;
        pauseUntilRef.current = 0;
        setStatus('error');
        setErrorDetail(detail);
    }, []);

    /** The decoder stopped or never loaded: start a fresh one, and give up only when nothing else can read. */
    const recoverWorker = useCallback((detail: string) => {
        workerReadyRef.current = false;
        workerInFlightRef.current = false;
        if (photoBusyRef.current) failPhoto(SCANNER_COPY.photoReadFailure);
        if (workerRestartTimerRef.current !== null) return;
        if (workerRestartsRef.current < MAX_WORKER_RESTARTS) {
            workerRestartsRef.current += 1;
            workerRestartTimerRef.current = window.setTimeout(() => {
                workerRestartTimerRef.current = null;
                setWorkerGeneration((generation) => generation + 1);
            }, 300 * workerRestartsRef.current);
            return;
        }
        workerFailureRef.current = detail;
        if (nativeDetectorRef.current) {
            setStatus((current) => current === 'warming' ? 'ready' : current);
            return;
        }
        setErrorDetail(detail);
        setStatus('error');
    }, [failPhoto]);

    useEffect(() => {
        const worker = new Worker(new URL('../features/scanning/qrDecoder.worker.ts', import.meta.url), { type: 'module' });
        workerRef.current = worker;
        worker.onmessage = (event: MessageEvent<DecoderWorkerResponse>) => {
            const message = event.data;
            if (message.type === 'ready') {
                workerReadyRef.current = true;
                setStatus((current) => current === 'warming' ? 'ready' : current);
                return;
            }
            if (message.type === 'init-error') {
                recoverWorker(SCANNER_COPY.engineLoadFailure);
                return;
            }

            workerInFlightRef.current = false;
            const transform = captureTransformsRef.current.get(message.requestId);
            captureTransformsRef.current.delete(message.requestId);
            if (!isCurrentScannerSession(message.sessionId, sessionRef.current)) return;
            if (message.type === 'decode-error') {
                if (message.source === 'photo') {
                    failPhoto(SCANNER_COPY.photoReadFailure);
                    return;
                }
                nextWorkerAttemptRef.current = performance.now() + 250;
                return;
            }

            workerRestartsRef.current = 0;
            workerIntervalRef.current = getAdaptiveDecodeInterval(message.durationMs);
            nextWorkerAttemptRef.current = performance.now() + workerIntervalRef.current;
            if (message.source === 'photo') {
                // A still photo has no aim; take the code nearest the middle of the picture.
                const centreX = message.width / 2;
                const centreY = message.height / 2;
                const best = [...message.candidates].sort((a, b) =>
                    Math.hypot(a.x - centreX, a.y - centreY) - Math.hypot(b.x - centreX, b.y - centreY))[0];
                if (best) {
                    acceptResult(best.text);
                    if (continuousRef.current) {
                        photoRetryTimerRef.current = window.setTimeout(
                            () => void startCameraRef.current(activeCameraIdRef.current || undefined),
                            SUCCESS_VISIBLE_MS,
                        );
                    }
                    return;
                }
                failPhoto(SCANNER_COPY.photoNotFound);
                return;
            }
            // Neighbours that are seen but not readable still mean the aim must be exact.
            if (message.unread.length > 1) neighboursUntilRef.current = performance.now() + NEIGHBOUR_MEMORY_MS;
            if (message.candidates.length && transform) {
                handleLiveCandidates(message.candidates.map((candidate) => ({
                    text: candidate.text,
                    x: transform.x + candidate.x / transform.scale,
                    y: transform.y + candidate.y / transform.scale,
                    size: candidate.size / transform.scale,
                })), performance.now(), message.unread.length);
                if (lockRef.current.text) {
                    // Read the held code again right away; the pass should not wait for the next turn.
                    enhancedHitRef.current = message.enhanced;
                    nextWorkerAttemptRef.current = performance.now() + 20;
                }
                return;
            }
            if (lockingTextRef.current) return;
            const largestUnread = message.unread.reduce((size, code) => Math.max(size, code.size), 0);
            setGuidance(getSearchGuidance({
                missMs: performance.now() - lastCandidateAtRef.current,
                brightness: message.brightness,
                sharpness: message.sharpness,
                unreadSize: largestUnread && transform ? largestUnread / transform.scale : null,
            }));
        };
        worker.onerror = () => recoverWorker(SCANNER_COPY.engineStopped);

        return () => {
            worker.terminate();
            workerRef.current = null;
            workerReadyRef.current = false;
            workerInFlightRef.current = false;
        };
    }, [acceptResult, failPhoto, handleLiveCandidates, recoverWorker, workerGeneration]);

    useEffect(() => {
        let cancelled = false;
        const initializeNativeDetector = async () => {
            const Detector = (globalThis as typeof globalThis & { BarcodeDetector?: BarcodeDetectorConstructor }).BarcodeDetector;
            if (!Detector) return;
            try {
                const formats = await Detector.getSupportedFormats();
                if (!cancelled && formats.includes('qr_code')) {
                    nativeDetectorRef.current = new Detector({ formats: ['qr_code'] });
                    setStatus((current) => current === 'warming' ? 'ready' : current);
                }
            } catch {
                nativeDetectorRef.current = null;
            }
        };
        void initializeNativeDetector();
        return () => {
            cancelled = true;
            nativeDetectorRef.current = null;
        };
    }, []);

    useEffect(() => {
        void startCamera();
        return () => {
            sessionRef.current += 1;
            stopCamera();
        };
    }, [startCamera, stopCamera]);

    useEffect(() => {
        const handleVisibilityChange = () => {
            if (document.visibilityState === 'hidden') {
                if (photoBusyRef.current) return;
                sessionRef.current += 1;
                stopCamera();
            } else if (wantsCameraRef.current && !photoBusyRef.current && !loopActiveRef.current) {
                cameraRetriesRef.current = 0;
                void startCamera(activeCameraIdRef.current || undefined);
            }
        };
        document.addEventListener('visibilitychange', handleVisibilityChange);
        return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
    }, [startCamera, stopCamera]);

    // Long scanning runs outlive interruptions: revive a frozen preview and a decoder that hangs.
    useEffect(() => {
        const watchdog = window.setInterval(() => {
            if (document.visibilityState !== 'visible' || photoBusyRef.current || !loopActiveRef.current) return;
            const now = performance.now();
            const silence = now - lastFrameAtRef.current;
            if (silence > 5000) {
                void startCameraRef.current(activeCameraIdRef.current || undefined);
            } else if (silence > 1800) {
                void videoRef.current?.play().catch(() => undefined);
            } else if (workerInFlightRef.current && now - workerSentAtRef.current > 5000) {
                recoverWorker(SCANNER_COPY.engineStopped);
            }
        }, 1000);
        return () => window.clearInterval(watchdog);
    }, [recoverWorker]);

    // The screen must not go dark between two codes.
    useEffect(() => {
        let released = false;
        let sentinel: WakeLockSentinel | null = null;
        const request = async () => {
            if (document.visibilityState !== 'visible' || !navigator.wakeLock) return;
            try {
                const next = await navigator.wakeLock.request('screen');
                if (released) void next.release().catch(() => undefined);
                else sentinel = next;
            } catch { /* Not allowed in low-power mode; scanning works without it. */ }
        };
        const handleVisibility = () => void request();
        void request();
        document.addEventListener('visibilitychange', handleVisibility);
        return () => {
            released = true;
            document.removeEventListener('visibilitychange', handleVisibility);
            void sentinel?.release().catch(() => undefined);
        };
    }, []);

    useEffect(() => {
        prepareAudio();
    }, [prepareAudio]);

    useEffect(() => () => {
        if (successTimerRef.current !== null) window.clearTimeout(successTimerRef.current);
        if (photoRetryTimerRef.current !== null) window.clearTimeout(photoRetryTimerRef.current);
        if (workerRestartTimerRef.current !== null) window.clearTimeout(workerRestartTimerRef.current);
        workerRestartTimerRef.current = null;
        const context = audioContextRef.current;
        audioContextRef.current = null;
        // Let the tone of the last scan ring out; screens often close the scanner with it.
        if (context && context.state !== 'closed') window.setTimeout(() => void context.close().catch(() => undefined), 400);
    }, []);

    const toggleTorch = async () => {
        const track = trackRef.current;
        if (!track || !capabilities.torch) return;
        const next = !torchOn;
        try {
            await adjustLens(track, lensRef, { torch: next });
            setTorchOn(next);
        } catch {
            setGuidance(SCANNER_COPY.torchFailure);
        }
    };

    const applyZoom = async (value: number) => {
        setZoom(value);
        resetLock();
        if (!capabilities.zoom || !trackRef.current) return;
        try {
            await adjustLens(trackRef.current, lensRef, { zoom: value });
        } catch {
            setGuidance(SCANNER_COPY.zoomFailure);
        }
    };

    const switchCamera = () => {
        if (cameras.length < 2) return;
        const currentIndex = cameras.findIndex((camera) => camera.deviceId === activeCameraId);
        const next = cameras[(currentIndex + 1 + cameras.length) % cameras.length];
        if (next) void startCamera(next.deviceId);
    };

    const retryScanner = () => {
        cameraRetriesRef.current = 0;
        workerRestartsRef.current = 0;
        workerFailureRef.current = null;
        if (!workerReadyRef.current) setWorkerGeneration((generation) => generation + 1);
        void startCamera(activeCameraIdRef.current || undefined);
    };

    const tapToFocus = async (event: React.PointerEvent<HTMLDivElement>) => {
        if (!capabilities.tapToFocus || !trackRef.current) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        const x = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
        const y = Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height));
        try {
            await trackRef.current.applyConstraints({
                advanced: [{ ...lensRef.current, focusMode: 'single-shot', pointsOfInterest: [{ x, y }] } as MediaTrackConstraintSet],
            });
            setGuidance(SCANNER_COPY.focusingGuidance);
            // A single focus would stay at this distance; go back to following for the codes after it.
            if (capabilities.continuousFocus) {
                const track = trackRef.current;
                if (refocusTimerRef.current !== null) window.clearTimeout(refocusTimerRef.current);
                refocusTimerRef.current = window.setTimeout(() => {
                    if (track.readyState !== 'live') return;
                    void adjustLens(track, lensRef, { focusMode: 'continuous' })
                        .catch(() => undefined);
                }, 2500);
            }
        } catch {
            // Some browsers expose focus capability but reject point coordinates.
        }
    };

    const handlePhoto = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file || !workerRef.current || finishedRef.current) return;
        photoBusyRef.current = true;
        pauseUntilRef.current = Number.POSITIVE_INFINITY;
        resetLock();
        setStatus('difficult-print');
        setGuidance(SCANNER_COPY.photoGuidance);
        try {
            const bitmap = await createImageBitmap(file);
            const canvas = document.createElement('canvas');
            canvas.width = bitmap.width;
            canvas.height = bitmap.height;
            const context = canvas.getContext('2d', { willReadFrequently: true });
            if (!context) throw new Error('Photo canvas unavailable.');
            context.drawImage(bitmap, 0, 0);
            bitmap.close();
            const image = context.getImageData(0, 0, canvas.width, canvas.height);
            const photoSession = ++sessionRef.current;
            stopFrameLoop();

            const sendWhenAvailable = () => {
                if (!workerRef.current || photoSession !== sessionRef.current) return;
                if (!workerReadyRef.current || workerInFlightRef.current) {
                    photoRetryTimerRef.current = window.setTimeout(sendWhenAvailable, 40);
                    return;
                }
                workerInFlightRef.current = true;
                workerRef.current.postMessage({
                    type: 'decode',
                    sessionId: photoSession,
                    requestId: ++requestRef.current,
                    width: image.width,
                    height: image.height,
                    rgba: image.data.buffer,
                    enhanced: true,
                    fullFrame: true,
                    source: 'photo',
                }, [image.data.buffer]);
            };
            sendWhenAvailable();
        } catch {
            failPhoto(SCANNER_COPY.photoReadFailure);
        }
    };

    const isCameraError = ['permission-denied', 'camera-busy', 'camera-unavailable', 'error'].includes(status);
    const isSuccess = status === 'success';
    const isLocking = Boolean(lockingText) && !isSuccess;
    const isStarting = status === 'opening' || status === 'warming';
    const zoomMinimum = capabilities.zoom?.min ?? 1;
    const zoomMaximum = capabilities.zoom ? capabilities.zoom.max : 2;
    const zoomPresets = ZOOM_PRESETS.filter((preset) => preset >= zoomMinimum - 0.01 && preset <= zoomMaximum + 0.01);
    const currentPreset = zoomPresets.reduce((best, preset) => (Math.abs(preset - zoom) < Math.abs(best - zoom) ? preset : best), zoomPresets[0] ?? 1);
    const lastScanMatch = lastScan && products ? findProductByScannedCode(lastScan, products) : null;
    const rejected = feedback?.ok === false;
    const showResult = Boolean(lastScan) && (isSuccess || continuous) && !isCameraError;
    const message = isLocking ? SCANNER_COPY.lockingGuidance : isStarting ? SCANNER_STATUS_COPY[status] : guidance;

    // One frame, one sentence under it, the controls within thumb reach. The result rises from below.
    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="ilios-scanner-title"
            onPointerDown={prepareAudio}
            className="ilios-scanner fixed inset-0 z-250 overflow-hidden bg-black font-sans text-white select-none"
        >
            <div
                ref={viewportRef}
                className="absolute inset-0 touch-none overflow-hidden"
                onPointerUp={(event) => void tapToFocus(event)}
            >
                <video
                    ref={videoRef}
                    className="h-full w-full origin-center object-cover"
                    style={{ transform: capabilities.zoom ? undefined : `scale(${zoom})` }}
                    playsInline
                    muted
                    autoPlay
                    aria-label={SCANNER_COPY.aria.preview}
                />

                <div className="pointer-events-none absolute inset-x-0 top-[44%] flex -translate-y-1/2 justify-center">
                    <div ref={reticleRef} className={`ilios-scanner-frame relative aspect-square w-[min(66vw,42vh,18rem)] rounded-[2rem] ${isCameraError ? 'invisible' : ''}`} aria-hidden="true">
                        <svg className="absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 100 100" fill="none" strokeLinecap="round">
                            <g className="transition-opacity duration-200" stroke="#fff" strokeWidth="1.6" opacity={isSuccess ? 0 : 1}>
                                <path d="M1 20 V12 Q1 1 12 1 H20" />
                                <path d="M80 1 H88 Q99 1 99 12 V20" />
                                <path d="M99 80 V88 Q99 99 88 99 H80" />
                                <path d="M20 99 H12 Q1 99 1 88 V80" />
                            </g>
                            {/* Fills while the camera rests on a code, empties the moment it moves. */}
                            <rect
                                ref={lockRingRef}
                                x="1" y="1" width="98" height="98" rx="11"
                                stroke="#b5d284"
                                strokeWidth="2.2"
                                pathLength={100}
                                strokeDasharray="100"
                                strokeDashoffset="100"
                                style={{ opacity: 0, transition: 'opacity .15s ease' }}
                            />
                            {isSuccess ? <rect x="1" y="1" width="98" height="98" rx="11" stroke="#b5d284" strokeWidth="2.2" /> : null}
                        </svg>
                        {isSuccess ? (
                            <span className="ilios-scanner-done absolute left-1/2 top-1/2 grid h-16 w-16 place-items-center rounded-full bg-white text-laurel-600">
                                <Check size={32} strokeWidth={2.75} />
                            </span>
                        ) : null}
                    </div>
                </div>

                {/* Follows the code that is being read. */}
                <div ref={targetBoxRef} className="ilios-scanner-target pointer-events-none absolute left-0 top-0 rounded-xl border-2 border-[#b5d284] bg-[#b5d284]/15 opacity-0" aria-hidden="true" />

                <div className="pointer-events-none absolute inset-x-0 top-[calc(44%+min(33vw,21vh,9rem)+1.5rem)] flex justify-center px-6">
                    {!isCameraError && !isSuccess ? (
                        <p role="status" className="flex min-h-10 items-center gap-2 rounded-full bg-black/55 px-4 py-2 text-center text-[15px] font-medium leading-snug">
                            {isStarting ? <Spinner size={16} /> : null}
                            {message}
                        </p>
                    ) : null}
                </div>
            </div>

            <header className="absolute inset-x-0 top-0 flex items-center gap-3 px-4 pt-[max(0.75rem,env(safe-area-inset-top))]">
                <button type="button" onClick={closeScanner} aria-label={SCANNER_COPY.aria.close} className={ROUND_BUTTON}><X size={21} aria-hidden /></button>
                <h1 id="ilios-scanner-title" className="min-w-0 flex-1 truncate text-center font-display text-base font-bold">{SCANNER_COPY.title}</h1>
                {cameras.length > 1 ? (
                    <button type="button" onClick={switchCamera} aria-label={SCANNER_COPY.aria.switchCamera} className={ROUND_BUTTON}><SwitchCamera size={20} aria-hidden /></button>
                ) : <span className="w-12" aria-hidden />}
            </header>

            {isCameraError ? (
                <div role="alert" className="absolute inset-x-5 top-1/2 mx-auto max-w-sm -translate-y-1/2 rounded-3xl bg-white p-6 text-center text-slate-900">
                    <span className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-amber-50 text-amber-700"><CameraOff size={23} aria-hidden /></span>
                    <h2 className="font-display text-lg font-bold">{SCANNER_STATUS_COPY[status]}</h2>
                    <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{errorDetail}</p>
                    <div className="mt-5 grid gap-2">
                        <Button variant="primary" size="lg" icon={RefreshCw} onClick={retryScanner}>{SCANNER_COPY.retry}</Button>
                        <Button size="lg" icon={ImagePlus} onClick={() => fileInputRef.current?.click()}>{SCANNER_COPY.photo}</Button>
                    </div>
                </div>
            ) : (
                <footer className="absolute inset-x-0 bottom-0 mx-auto flex max-w-md flex-col gap-4 px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
                    {showResult ? (
                        <div key={scanSequence} role={rejected ? 'alert' : 'status'} className="ilios-scanner-result flex items-center gap-3 rounded-2xl bg-white p-2.5 text-slate-900">
                            {rejected
                                ? <span className="grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-red-50 text-red-700"><AlertTriangle size={24} strokeWidth={2.25} aria-hidden /></span>
                                : lastScanMatch?.product.image_url
                                ? <ProductPhoto sku={lastScanMatch.product.sku} src={lastScanMatch.product.image_url} alt="" className="h-14 w-14 shrink-0 rounded-xl object-cover" />
                                : <span className="grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-laurel-100 text-laurel-700"><Check size={24} strokeWidth={2.5} aria-hidden /></span>}
                            <span className="min-w-0 flex-1">
                                <SkuColorizedText
                                    sku={lastScanMatch?.product.sku || lastScan}
                                    suffix={lastScanMatch ? (lastScanMatch.variant?.suffix || '') : undefined}
                                    gender={lastScanMatch?.product.gender}
                                    className="block truncate text-lg leading-tight"
                                    masterClassName="text-slate-900"
                                />
                                <span className={rejected ? 'block text-sm font-medium leading-snug text-red-700' : 'block truncate text-sm text-slate-500'}>
                                    {feedback?.message ?? lastScanMatch?.product.category ?? SCANNER_COPY.capturedGuidance}
                                </span>
                            </span>
                            {continuous ? (
                                <span className="shrink-0 px-2 text-center">
                                    <span className="block text-xl font-semibold leading-none tabular-nums">{formatNumber(scanCount)}</span>
                                    <span className="mt-1 block text-xs text-slate-500">{SCANNER_COPY.scanCount}</span>
                                </span>
                            ) : null}
                        </div>
                    ) : null}
                    <div className={`flex items-center justify-between gap-2 transition-opacity duration-200 ${isSuccess && !continuous ? 'pointer-events-none opacity-0' : ''}`}>
                        <button type="button" onClick={() => fileInputRef.current?.click()} aria-label={SCANNER_COPY.aria.photo} className={ROUND_BUTTON}><ImagePlus size={21} aria-hidden /></button>
                        {zoomPresets.length > 1 ? (
                            <div className="flex rounded-full bg-black/55 p-1" role="group" aria-label={SCANNER_COPY.aria.zoomPreset}>
                                {zoomPresets.map((preset) => (
                                    <button
                                        key={preset}
                                        type="button"
                                        onClick={() => void applyZoom(preset)}
                                        aria-pressed={currentPreset === preset}
                                        className={`h-11 min-w-12 rounded-full px-2.5 text-sm font-semibold tabular-nums transition-colors ${currentPreset === preset ? 'bg-white text-slate-900' : 'text-white'}`}
                                    >
                                        {formatDecimal(preset, preset % 1 ? 1 : 0)}×
                                    </button>
                                ))}
                            </div>
                        ) : null}
                        {capabilities.torch ? (
                            <button
                                type="button"
                                onClick={() => void toggleTorch()}
                                aria-label={torchOn ? SCANNER_COPY.aria.torchOff : SCANNER_COPY.aria.torchOn}
                                aria-pressed={torchOn}
                                className={torchOn ? ROUND_BUTTON.replace('bg-black/55 text-white', 'bg-white text-slate-900') : ROUND_BUTTON}
                            >
                                <Flashlight size={21} aria-hidden />
                            </button>
                        ) : <span className="w-12" aria-hidden />}
                    </div>
                </footer>
            )}

            <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={(event) => void handlePhoto(event)} />

            <style>{`
                @keyframes ilios-scanner-in { from { opacity: 0; } }
                @keyframes ilios-scanner-rise { from { opacity: 0; transform: translateY(24px); } }
                @keyframes ilios-scanner-pop { from { opacity: 0; transform: translate(-50%, -50%) scale(.6); } }
                .ilios-scanner { animation: ilios-scanner-in .2s ease-out; }
                .ilios-scanner-frame { box-shadow: 0 0 0 200vmax rgba(5, 8, 3, .5); }
                .ilios-scanner-done { transform: translate(-50%, -50%); animation: ilios-scanner-pop .24s cubic-bezier(.2, .9, .3, 1.3); }
                .ilios-scanner-result { animation: ilios-scanner-rise .26s cubic-bezier(.22, 1, .36, 1); }
                .ilios-scanner-target { transition: transform .12s ease-out, width .12s ease-out, height .12s ease-out, opacity .15s ease; }
                @media (prefers-reduced-motion: reduce) {
                    .ilios-scanner, .ilios-scanner-done, .ilios-scanner-result { animation: none; }
                    .ilios-scanner-target { transition: none; }
                }
            `}</style>
        </div>
    );
}
