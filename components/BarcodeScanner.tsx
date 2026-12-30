import ProductPhoto from './products/ProductPhoto';
import Spinner from './ui/Spinner';
import { Button } from './ui/kit';
import { formatDecimal, formatNumber } from '../utils/numberFormat';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { Product } from '../types';
import { CameraOff, Check, Flashlight, ImagePlus, RefreshCw, SwitchCamera, X } from 'lucide-react';
import {
    EMPTY_SCAN_LOCK,
    computeObjectCoverCrop,
    describeCameraError,
    expireScanLock,
    getAdaptiveDecodeInterval,
    getScanLockProgress,
    isCurrentScannerSession,
    isDuplicateScan,
    mapVideoPointToViewport,
    observeScanLock,
    pickAimedCandidate,
    type AimCandidate,
    type ScanLockState,
} from '../features/scanning/scannerEngine';
import {
    DecoderWorkerResponse,
    QrCandidate,
    ScannerCapabilities,
    ScannerStatus,
} from '../features/scanning/scannerTypes';
import { SCANNER_COPY, SCANNER_STATUS_COPY } from '../features/scanning/scannerCopy';
import { findProductByScannedCode } from '../utils/pricingEngine';
import SkuColorizedText from './SkuColorizedText';

interface Props {
    onScan: (result: string) => void;
    onClose: () => void;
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
const ROUND_BUTTON = 'grid h-12 w-12 shrink-0 place-items-center rounded-full bg-black/55 text-white transition-colors outline-hidden focus-visible:ring-2 focus-visible:ring-white';
const ZOOM_PRESETS = [1, 1.5, 2, 3];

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
    const lastAcceptedRef = useRef<{ text: string; at: number } | null>(null);
    const lockRef = useRef<ScanLockState>(EMPTY_SCAN_LOCK);
    const lockingTextRef = useRef<string | null>(null);
    const offTargetUntilRef = useRef(0);
    const digitalZoomRef = useRef(1.2);
    const audioContextRef = useRef<AudioContext | null>(null);
    const onScanRef = useRef(onScan);
    const onCloseRef = useRef(onClose);
    const continuousRef = useRef(continuous);
    const activeCameraIdRef = useRef('');
    const wasCameraActiveBeforeHideRef = useRef(false);
    const scheduleFrameRef = useRef<(sessionId: number) => void>(() => undefined);

    const [status, setStatus] = useState<ScannerStatus>('opening');
    const [errorDetail, setErrorDetail] = useState('');
    const [lastScan, setLastScan] = useState('');
    const [scanCount, setScanCount] = useState(0);
    const [lockingText, setLockingText] = useState<string | null>(null);
    const [guidance, setGuidance] = useState<string>(SCANNER_COPY.initialGuidance);
    const [capabilities, setCapabilities] = useState<ScannerCapabilities>(EMPTY_CAPABILITIES);
    const [torchOn, setTorchOn] = useState(false);
    const [zoom, setZoom] = useState(1.2);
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
        streamRef.current?.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        trackRef.current = null;
        if (videoRef.current) videoRef.current.srcObject = null;
        setTorchOn(false);
        resetLock();
    }, [resetLock, stopFrameLoop]);

    const closeScanner = useCallback(() => {
        sessionRef.current += 1;
        stopCamera();
        onCloseRef.current();
    }, [stopCamera]);

    const playSuccessFeedback = useCallback(async () => {
        if ('vibrate' in navigator) navigator.vibrate([30, 45, 30]);
        try {
            const AudioContextConstructor = window.AudioContext || (window as typeof window & {
                webkitAudioContext?: typeof AudioContext;
            }).webkitAudioContext;
            if (!AudioContextConstructor) return;
            const context = audioContextRef.current ?? new AudioContextConstructor();
            audioContextRef.current = context;
            if (context.state === 'suspended') await context.resume();
            const oscillator = context.createOscillator();
            const gain = context.createGain();
            oscillator.connect(gain);
            gain.connect(context.destination);
            oscillator.type = 'sine';
            oscillator.frequency.setValueAtTime(1050, context.currentTime);
            oscillator.frequency.exponentialRampToValueAtTime(1650, context.currentTime + 0.09);
            gain.gain.setValueAtTime(0.07, context.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.16);
            oscillator.start();
            oscillator.stop(context.currentTime + 0.18);
        } catch {
            // Feedback is deliberately best-effort; decoding must never depend on audio.
        }
    }, []);

    const acceptResult = useCallback((rawValue: string) => {
        const text = rawValue.trim();
        if (!text) return;
        const now = Date.now();
        if (isDuplicateScan(text, lastAcceptedRef.current, now)) return;

        lastAcceptedRef.current = { text, at: now };
        pauseUntilRef.current = performance.now() + (continuousRef.current ? 650 : 1000);
        setLockTarget(null);
        setLastScan(text);
        setScanCount((count) => count + 1);
        setStatus('success');
        setGuidance(SCANNER_COPY.capturedGuidance);
        void playSuccessFeedback();

        if (successTimerRef.current !== null) window.clearTimeout(successTimerRef.current);
        if (continuousRef.current) {
            onScanRef.current(text);
            successTimerRef.current = window.setTimeout(() => {
                setStatus('ready');
                setGuidance(SCANNER_COPY.nextGuidance);
            }, 650);
        } else {
            // Long enough to see which code was read.
            successTimerRef.current = window.setTimeout(() => {
                onScanRef.current(text);
                closeScanner();
            }, 520);
        }
    }, [closeScanner, playSuccessFeedback, setLockTarget]);

    /**
     * Single gate for every live decode. Only the code centred in the aim circle can build a
     * lock, and it must hold there for a short dwell before it is accepted — so sweeping the
     * phone across a tray of neighbouring labels never fires on the wrong piece.
     */
    const handleLiveCandidates = useCallback((videoCandidates: QrCandidate[], now: number) => {
        const video = videoRef.current;
        const viewport = viewportRef.current;
        const reticle = reticleRef.current;
        if (!video || !viewport || !reticle || !videoCandidates.length) return;
        if (now < pauseUntilRef.current) return;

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
            radius: reticleBounds.width * AIM_RADIUS_RATIO,
        };
        const aimed = pickAimedCandidate(candidates, aim);
        if (!aimed) {
            if (!lockRef.current.text && now > offTargetUntilRef.current) {
                offTargetUntilRef.current = now + 1600;
                setGuidance(SCANNER_COPY.offTargetGuidance);
            }
            return;
        }

        const observation = observeScanLock(lockRef.current, aimed.text, now, undefined, aimed);
        lockRef.current = observation.state;
        if (observation.confirmed) {
            acceptResult(aimed.text);
            return;
        }
        if (!observation.state.text) return;

        const box = targetBoxRef.current;
        if (box) {
            const side = Math.max(48, aimed.size * 1.18);
            box.style.width = `${side}px`;
            box.style.height = `${side}px`;
            box.style.transform = `translate3d(${aimed.x - side / 2}px, ${aimed.y - side / 2}px, 0)`;
            box.style.opacity = '1';
        }
        if (lockingTextRef.current !== aimed.text) setGuidance(SCANNER_COPY.lockingGuidance);
        setLockTarget(aimed.text);
        paintLock(observation.progress);
    }, [acceptResult, paintLock, setLockTarget]);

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
        const fullFrame = attemptRef.current % 5 === 0;
        const capture = captureCameraFrame(fullFrame);
        if (!capture || !workerRef.current) return;
        const { image, transform } = capture;

        const enhanced = now - startedAtRef.current >= 600 && attemptRef.current % 2 === 0;
        if (enhanced) setStatus((current) => current === 'success' ? current : 'difficult-print');
        const requestId = ++requestRef.current;
        captureTransformsRef.current.set(requestId, transform);
        workerInFlightRef.current = true;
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

        const lock = expireScanLock(lockRef.current, now);
        lockRef.current = lock;
        if (lock.text) {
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
            now - nativeLastAttemptRef.current >= 100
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
        if (now - startedAtRef.current > 600 && status !== 'success') {
            setStatus((current) => current === 'ready' ? 'difficult-print' : current);
        }
    }, [dispatchFrameToWorker, handleLiveCandidates, paintLock, setLockTarget, status]);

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

    const initializeCapabilities = useCallback(async (track: MediaStreamTrack) => {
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
        setCapabilities(nextCapabilities);

        if (nextCapabilities.continuousFocus) {
            try {
                await track.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] });
            } catch { /* Capability reports are advisory on some Android devices. */ }
        }

        if (zoomCapability) {
            const startZoom = Math.min(zoomCapability.max, Math.max(zoomCapability.min, 1.2));
            try {
                await track.applyConstraints({ advanced: [{ zoom: startZoom } as MediaTrackConstraintSet] });
                setZoom(startZoom);
            } catch {
                setCapabilities((current) => ({ ...current, zoom: null }));
                setZoom(1.2);
            }
        } else {
            setZoom(1.2);
        }
    }, []);

    const startCamera = useCallback(async (deviceId?: string) => {
        const sessionId = ++sessionRef.current;
        stopCamera();
        attemptRef.current = 0;
        captureTransformsRef.current.clear();
        setCapabilities(EMPTY_CAPABILITIES);
        setErrorDetail('');
        setStatus('opening');
        setGuidance(SCANNER_COPY.startingGuidance);

        if (!navigator.mediaDevices?.getUserMedia) {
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
            await video.play();
            if (!trackRef.current) throw new Error('Camera returned no video track.');
            await initializeCapabilities(trackRef.current);
            const settings = trackRef.current.getSettings();
            const resolvedCameraId = settings.deviceId ?? deviceId ?? '';
            activeCameraIdRef.current = resolvedCameraId;
            setActiveCameraId(resolvedCameraId);
            const devices = await navigator.mediaDevices.enumerateDevices();
            setCameras(devices.filter((item) => item.kind === 'videoinput'));
            startedAtRef.current = performance.now();
            nextWorkerAttemptRef.current = startedAtRef.current;
            setStatus(workerReadyRef.current ? 'ready' : 'warming');
            setGuidance(SCANNER_COPY.readyGuidance);
            scheduleFrameRef.current(sessionId);
        } catch (error) {
            if (sessionId !== sessionRef.current) return;
            stopCamera();
            const info = describeCameraError(error);
            setStatus(info.status);
            setErrorDetail(info.detail);
        }
    }, [initializeCapabilities, stopCamera]);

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
                workerReadyRef.current = false;
                setErrorDetail(SCANNER_COPY.engineLoadFailure);
                setStatus((current) => current === 'opening' ? current : 'error');
                return;
            }

            workerInFlightRef.current = false;
            const transform = captureTransformsRef.current.get(message.requestId);
            captureTransformsRef.current.delete(message.requestId);
            if (!isCurrentScannerSession(message.sessionId, sessionRef.current)) return;
            if (message.type === 'decode-error') {
                nextWorkerAttemptRef.current = performance.now() + 250;
                return;
            }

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
                        window.setTimeout(() => void startCamera(activeCameraIdRef.current || undefined), 720);
                    }
                    return;
                }
                pauseUntilRef.current = 0;
                setStatus('error');
                setErrorDetail(SCANNER_COPY.photoNotFound);
                return;
            }
            if (message.candidates.length && transform) {
                handleLiveCandidates(message.candidates.map((candidate) => ({
                    text: candidate.text,
                    x: transform.x + candidate.x / transform.scale,
                    y: transform.y + candidate.y / transform.scale,
                    size: candidate.size / transform.scale,
                })), performance.now());
                return;
            }
            if (lockingTextRef.current) return;
            if (message.brightness < 58) {
                setGuidance(SCANNER_COPY.darkGuidance);
            } else if (message.sharpness < 5.5) {
                setGuidance(SCANNER_COPY.softGuidance);
            } else if (performance.now() - startedAtRef.current > 1200) {
                setGuidance(SCANNER_COPY.closerGuidance);
            }
        };
        worker.onerror = () => {
            workerReadyRef.current = false;
            workerInFlightRef.current = false;
            setErrorDetail(SCANNER_COPY.engineStopped);
            setStatus('error');
        };

        return () => {
            worker.terminate();
            workerRef.current = null;
            workerReadyRef.current = false;
            workerInFlightRef.current = false;
        };
    }, [acceptResult, handleLiveCandidates, startCamera, workerGeneration]);

    useEffect(() => {
        let cancelled = false;
        const initializeNativeDetector = async () => {
            const Detector = (globalThis as typeof globalThis & { BarcodeDetector?: BarcodeDetectorConstructor }).BarcodeDetector;
            if (!Detector) return;
            try {
                const formats = await Detector.getSupportedFormats();
                if (!cancelled && formats.includes('qr_code')) {
                    nativeDetectorRef.current = new Detector({ formats: ['qr_code'] });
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
                wasCameraActiveBeforeHideRef.current = trackRef.current?.readyState === 'live';
                sessionRef.current += 1;
                stopCamera();
            } else if (wasCameraActiveBeforeHideRef.current) {
                wasCameraActiveBeforeHideRef.current = false;
                void startCamera(activeCameraIdRef.current || undefined);
            }
        };
        document.addEventListener('visibilitychange', handleVisibilityChange);
        return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
    }, [startCamera, stopCamera]);

    useEffect(() => () => {
        if (successTimerRef.current !== null) window.clearTimeout(successTimerRef.current);
        if (photoRetryTimerRef.current !== null) window.clearTimeout(photoRetryTimerRef.current);
        const context = audioContextRef.current;
        if (context && context.state !== 'closed') void context.close();
    }, []);

    const toggleTorch = async () => {
        const track = trackRef.current;
        if (!track || !capabilities.torch) return;
        const next = !torchOn;
        try {
            await track.applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] });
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
            await trackRef.current.applyConstraints({ advanced: [{ zoom: value } as MediaTrackConstraintSet] });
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
                advanced: [{ focusMode: 'single-shot', pointsOfInterest: [{ x, y }] } as MediaTrackConstraintSet],
            });
            setGuidance(SCANNER_COPY.focusingGuidance);
        } catch {
            // Some browsers expose focus capability but reject point coordinates.
        }
    };

    const handlePhoto = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file || !workerRef.current) return;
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

            const sendWhenAvailable = () => {
                if (!workerRef.current || photoSession !== sessionRef.current) return;
                if (workerInFlightRef.current) {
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
            pauseUntilRef.current = 0;
            setStatus('error');
            setErrorDetail(SCANNER_COPY.photoReadFailure);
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
    const showResult = Boolean(lastScan) && (isSuccess || continuous) && !isCameraError;
    const message = isLocking ? SCANNER_COPY.lockingGuidance : isStarting ? SCANNER_STATUS_COPY[status] : guidance;

    // One frame, one sentence under it, the controls within thumb reach. The result rises from below.
    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="ilios-scanner-title"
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
                        <div key={scanCount} aria-live="polite" className="ilios-scanner-result flex items-center gap-3 rounded-2xl bg-white p-2.5 text-slate-900">
                            {lastScanMatch?.product.image_url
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
                                <span className="block truncate text-sm text-slate-500">{lastScanMatch?.product.category ?? SCANNER_COPY.capturedGuidance}</span>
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
