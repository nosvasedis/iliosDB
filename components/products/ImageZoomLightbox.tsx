import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import { formatNumber } from '../../utils/numberFormat';
import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, ImageIcon, Minus, Plus, X } from 'lucide-react';
import SkuColorizedText from '../SkuColorizedText';

export interface ZoomGalleryItem {
    sku: string;
    imageUrl: string | null;
    /** Secondary line under the SKU, e.g. category. */
    label?: string;
}

interface Props {
    imageUrl: string;
    sku: string;
    onClose: () => void;
    /** Optional sequence to step through (e.g. the members of a set). */
    gallery?: ZoomGalleryItem[];
    initialIndex?: number;
}

const MIN_SCALE = 1;
const MAX_SCALE = 6;
const STEP = 1.5;
const DOUBLE_TAP_SCALE = 2.5;
const DISMISS_DISTANCE = 110;
const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
const ROUND = 'grid h-12 w-12 place-items-center rounded-full bg-white text-slate-700 shadow-[0_4px_20px_-6px_rgb(36_49_26/0.35)] outline-hidden transition-[color,scale] hover:text-slate-900 active:scale-95 focus-visible:ring-2 focus-visible:ring-laurel-600';

type View = { scale: number; x: number; y: number };
const RESET_VIEW: View = { scale: 1, x: 0, y: 0 };

/** The same photo where it was tapped: the big one grows out of it and returns there. */
function findOrigin(url: string | null, own: HTMLElement | null): DOMRect | null {
    if (!url) return null;
    for (const image of document.querySelectorAll('img')) {
        if (image.getAttribute('src') !== url || own?.contains(image)) continue;
        const rect = image.getBoundingClientRect();
        if (rect.width > 24 && rect.bottom > 0 && rect.top < window.innerHeight && rect.right > 0 && rect.left < window.innerWidth) return rect;
    }
    return null;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/**
 * Full-screen photo viewer: wheel zoom toward the cursor, drag to pan,
 * two-finger pinch, double-click / double-tap, keyboard (+ − 0 ← → Esc).
 * At its natural size a sideways swipe changes photo and a pull up or down puts it back.
 */
export default function ImageZoomLightbox({ imageUrl, sku, onClose, gallery, initialIndex = 0 }: Props) {
    const dialogRef = useRef<HTMLDialogElement>(null);
    const stageRef = useRef<HTMLDivElement>(null);
    const imageRef = useRef<HTMLImageElement>(null);
    const frameRef = useRef<HTMLDivElement>(null);
    const titleId = useId();

    const items: ZoomGalleryItem[] = gallery?.length ? gallery : [{ sku, imageUrl }];
    const [index, setIndex] = useState(() => clamp(initialIndex, 0, items.length - 1));
    const current = items[clamp(index, 0, items.length - 1)];
    const hasGallery = items.length > 1;

    const [view, setView] = useState<View>(RESET_VIEW);
    const viewRef = useRef(view);
    viewRef.current = view;
    const [imageFailed, setImageFailed] = useState(false);
    const [isPanning, setIsPanning] = useState(false);
    const [ratio, setRatio] = useState(1);
    const [pull, setPull] = useState({ x: 0, y: 0 });
    const pullRef = useRef(pull);
    const velocity = useRef({ x: 0, y: 0, time: 0 });
    const closing = useRef(false);
    const canZoom = !!current.imageUrl && !imageFailed;

    const pointers = useRef(new Map<number, { x: number; y: number }>());
    const gesture = useRef<{ distance: number; scale: number; midX: number; midY: number; x: number; y: number } | null>(null);
    const lastTap = useRef<{ time: number; x: number; y: number } | null>(null);
    const downAt = useRef(new Map<number, { x: number; y: number }>());

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return;
        const previousOverflow = document.body.style.overflow;
        const previousFocus = document.activeElement;
        dialog.showModal();
        document.body.style.overflow = 'hidden';
        return () => {
            dialog.close();
            document.body.style.overflow = previousOverflow;
            if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
        };
    }, []);

    useEffect(() => {
        setImageFailed(false);
        setView(RESET_VIEW);
        movePull(0, 0);
    }, [current.imageUrl, current.sku]);

    const movePull = (x: number, y: number) => { pullRef.current = { x, y }; setPull({ x, y }); };

    const still = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    /** Where the photo has to stand to cover the small one. */
    const overOrigin = () => {
        const frame = frameRef.current;
        const origin = findOrigin(current.imageUrl, dialogRef.current);
        if (!frame?.animate || !origin || still()) return null;
        const box = frame.getBoundingClientRect();
        if (!box.width) return null;
        return { frame, transform: `translate(${origin.left + origin.width / 2 - (box.left + box.width / 2)}px, ${origin.top + origin.height / 2 - (box.top + box.height / 2)}px) scale(${Math.max(origin.width / box.width, origin.height / box.height)})` };
    };

    const arrived = useRef(false);
    const handleLoad = (event: React.SyntheticEvent<HTMLImageElement>) => {
        const image = event.currentTarget;
        if (image.naturalWidth && image.naturalHeight) setRatio(image.naturalWidth / image.naturalHeight);
        if (arrived.current) return;
        arrived.current = true;
        requestAnimationFrame(() => {
            const from = overOrigin();
            from?.frame.animate([{ transform: from.transform }, { transform: 'none' }], { duration: 360, easing: EASE });
        });
    };

    const close = () => {
        if (closing.current) return;
        closing.current = true;
        const to = viewRef.current.scale === 1 ? overOrigin() : null;
        const dialog = dialogRef.current;
        if (!dialog?.animate || still()) { onClose(); return; }
        const { x, y } = pullRef.current;
        to?.frame.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: to.transform }], { duration: 240, easing: EASE, fill: 'forwards' });
        const fade = dialog.animate([{ opacity: 1 }, { opacity: 0 }], { duration: to ? 130 : 160, delay: to ? 130 : 0, easing: 'ease-in', fill: 'forwards' });
        fade.finished.then(onClose, onClose);
    };

    /** Keep the scaled image covering the stage: no panning past its edges. */
    const constrain = useCallback((next: View): View => {
        const stage = stageRef.current;
        const image = imageRef.current;
        const scale = clamp(next.scale, MIN_SCALE, MAX_SCALE);
        if (!stage || !image || scale <= MIN_SCALE) return { scale: MIN_SCALE, x: 0, y: 0 };
        const maxX = Math.max(0, (image.offsetWidth * scale - stage.clientWidth) / 2);
        const maxY = Math.max(0, (image.offsetHeight * scale - stage.clientHeight) / 2);
        return { scale, x: clamp(next.x, -maxX, maxX), y: clamp(next.y, -maxY, maxY) };
    }, []);

    /** Zoom so that the stage point (clientX, clientY) stays under the cursor. */
    const zoomAt = useCallback((targetScale: number, clientX?: number, clientY?: number) => {
        const stage = stageRef.current;
        setView((previous) => {
            const scale = clamp(targetScale, MIN_SCALE, MAX_SCALE);
            if (!stage || clientX === undefined || clientY === undefined) {
                return constrain({ scale, x: previous.x * (scale / previous.scale), y: previous.y * (scale / previous.scale) });
            }
            const rect = stage.getBoundingClientRect();
            const px = clientX - (rect.left + rect.width / 2);
            const py = clientY - (rect.top + rect.height / 2);
            const ratio = scale / previous.scale;
            return constrain({ scale, x: px - (px - previous.x) * ratio, y: py - (py - previous.y) * ratio });
        });
    }, [constrain]);

    // Wheel must be non-passive to stop the page from scrolling.
    useLayoutEffect(() => {
        const stage = stageRef.current;
        if (!stage) return;
        const onWheel = (event: WheelEvent) => {
            event.preventDefault();
            const factor = Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.0025));
            zoomAt(viewRef.current.scale * factor, event.clientX, event.clientY);
        };
        stage.addEventListener('wheel', onWheel, { passive: false });
        return () => stage.removeEventListener('wheel', onWheel);
    }, [zoomAt]);

    const goTo = useCallback((delta: number) => {
        if (!hasGallery) return;
        setIndex((value) => (value + delta + items.length) % items.length);
    }, [hasGallery, items.length]);

    const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
        if (imageFailed || event.button > 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
        downAt.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
        const points = [...pointers.current.values()];
        if (points.length === 2) {
            lastTap.current = null;
            const [a, b] = points;
            movePull(0, 0);
            gesture.current = {
                distance: Math.hypot(a.x - b.x, a.y - b.y) || 1,
                scale: viewRef.current.scale,
                midX: (a.x + b.x) / 2,
                midY: (a.y + b.y) / 2,
                x: viewRef.current.x,
                y: viewRef.current.y,
            };
        } else if (points.length === 1) {
            gesture.current = null;
            velocity.current = { x: 0, y: 0, time: event.timeStamp };
            setIsPanning(true);
        }
    };

    const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
        const previous = pointers.current.get(event.pointerId);
        if (!previous) return;
        pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
        const points = [...pointers.current.values()];

        if (points.length >= 2 && gesture.current) {
            const [a, b] = points;
            const start = gesture.current;
            const distance = Math.hypot(a.x - b.x, a.y - b.y) || 1;
            const scale = clamp(start.scale * (distance / start.distance), MIN_SCALE, MAX_SCALE);
            const stage = stageRef.current;
            if (!stage) return;
            const rect = stage.getBoundingClientRect();
            const startPx = start.midX - (rect.left + rect.width / 2);
            const startPy = start.midY - (rect.top + rect.height / 2);
            const midX = (a.x + b.x) / 2;
            const midY = (a.y + b.y) / 2;
            const ratio = scale / start.scale;
            setView(constrain({
                scale,
                x: startPx - (startPx - start.x) * ratio + (midX - start.midX),
                y: startPy - (startPy - start.y) * ratio + (midY - start.midY),
            }));
            return;
        }

        if (viewRef.current.scale > 1) {
            const dx = event.clientX - previous.x;
            const dy = event.clientY - previous.y;
            const elapsed = Math.max(1, event.timeStamp - velocity.current.time);
            velocity.current = { x: dx / elapsed, y: dy / elapsed, time: event.timeStamp };
            setView((current) => constrain({ ...current, x: current.x + dx, y: current.y + dy }));
            return;
        }

        // Natural size: the photo follows the finger along one direction.
        const start = downAt.current.get(event.pointerId);
        if (!start || gesture.current) return;
        const dx = event.clientX - start.x;
        const dy = event.clientY - start.y;
        if (Math.hypot(dx, dy) < 8) return;
        if (Math.abs(dy) >= Math.abs(dx)) movePull(0, dy);
        else movePull(hasGallery ? dx : dx * 0.2, 0);
    };

    const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
        const down = downAt.current.get(event.pointerId);
        const wasMultiTouch = pointers.current.size > 1 || gesture.current !== null;
        pointers.current.delete(event.pointerId);
        downAt.current.delete(event.pointerId);
        if (pointers.current.size < 2) gesture.current = null;
        if (pointers.current.size === 0) {
            setIsPanning(false);
            const { x, y } = pullRef.current;
            if (viewRef.current.scale > 1 && !wasMultiTouch && event.timeStamp - velocity.current.time < 60) {
                // It keeps gliding a little after the finger leaves.
                const { x: vx, y: vy } = velocity.current;
                setView((current) => constrain({ ...current, x: current.x + vx * 160, y: current.y + vy * 160 }));
            } else if (event.type === 'pointerup' && Math.abs(y) > DISMISS_DISTANCE) {
                close();
                return;
            } else if (x || y) {
                if (event.type === 'pointerup' && hasGallery && Math.abs(x) > 60) goTo(x < 0 ? 1 : -1);
                movePull(0, 0);
            }
        }

        // Double-click / double-tap: two short taps that did not move (one handler for mouse, touch and pen).
        const isTap = !!down && Math.hypot(down.x - event.clientX, down.y - event.clientY) < 8;
        if (canZoom && isTap && !wasMultiTouch && event.type === 'pointerup') {
            const now = Date.now();
            const last = lastTap.current;
            if (last && now - last.time < 300 && Math.hypot(last.x - event.clientX, last.y - event.clientY) < 30) {
                lastTap.current = null;
                zoomAt(viewRef.current.scale > 1 ? 1 : DOUBLE_TAP_SCALE, event.clientX, event.clientY);
            } else {
                lastTap.current = { time: now, x: event.clientX, y: event.clientY };
            }
        }
    };

    // On top of the window it was opened from: Escape puts away the photo, not the window.
    useEscapeToClose(() => close());

    const handleKeyDown = (event: React.KeyboardEvent) => {
        event.stopPropagation();
        if (event.key === 'Escape') { event.preventDefault(); close(); }
        else if (event.key === '+' || event.key === '=') { event.preventDefault(); zoomAt(viewRef.current.scale * STEP); }
        else if (event.key === '-' || event.key === '_') { event.preventDefault(); zoomAt(viewRef.current.scale / STEP); }
        else if (event.key === '0') { event.preventDefault(); setView(RESET_VIEW); }
        else if (event.key === 'ArrowLeft' && hasGallery) { event.preventDefault(); goTo(-1); }
        else if (event.key === 'ArrowRight' && hasGallery) { event.preventDefault(); goTo(1); }
    };

    const zoomPercent = formatNumber(Math.round(view.scale * 100));
    const settling = isPanning || gesture.current ? 'none' : `transform 320ms ${EASE}`;
    const faded = Math.min(0.75, Math.abs(pull.y) / 420);
    const hold = { onPointerDown: (event: React.PointerEvent) => event.stopPropagation(), onPointerUp: (event: React.PointerEvent) => event.stopPropagation() };

    // Nothing around the piece but light: name on one side, close on the other, zoom within thumb reach.
    return createPortal(
        <dialog
            ref={dialogRef}
            tabIndex={-1}
            aria-labelledby={titleId}
            className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none overflow-hidden border-0 bg-transparent p-0 text-slate-900 backdrop:bg-transparent"
            onCancel={(event) => { event.preventDefault(); close(); }}
            onKeyDown={handleKeyDown}
            onClick={(event) => event.stopPropagation()}
            onMouseDown={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
            onTouchStart={(event) => event.stopPropagation()}
        >
            <div className="absolute inset-0 bg-slate-100/95 backdrop-blur-2xl animate-in fade-in duration-300" style={{ opacity: 1 - faded }} aria-hidden />
            <div
                ref={stageRef}
                className={`absolute inset-0 select-none overflow-hidden ${canZoom ? (view.scale > 1 ? (isPanning ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-zoom-in') : ''}`}
                style={{ touchAction: 'none', containerType: 'size' }}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
            >
                {canZoom ? (
                    <div className="grid h-full w-full place-items-center">
                        <div ref={frameRef}>
                            <img
                                ref={imageRef}
                                key={current.imageUrl}
                                src={current.imageUrl!}
                                alt={current.sku}
                                draggable={false}
                                decoding="async"
                                onLoad={handleLoad}
                                onError={() => setImageFailed(true)}
                                className={`block max-w-none rounded-3xl bg-white object-contain shadow-[0_30px_80px_-30px_rgb(36_49_26/0.45)] will-change-transform ${arrived.current ? 'ilios-photo-in' : ''}`}
                                style={{
                                    aspectRatio: ratio,
                                    width: `min(100cqw - 1.5rem, (100cqh - ${hasGallery ? '16rem' : '11rem'}) * ${ratio})`,
                                    transform: `translate3d(${view.x + pull.x}px, ${view.y + pull.y}px, 0) scale(${view.scale * (1 - faded * 0.25)})`,
                                    transition: settling,
                                }}
                            />
                        </div>
                    </div>
                ) : (
                    <div className="flex h-full flex-col items-center justify-center gap-3 text-slate-500">
                        <ImageIcon size={48} strokeWidth={1.25} aria-hidden />
                        <p>{current.imageUrl ? 'Δεν ήταν δυνατή η φόρτωση της φωτογραφίας.' : 'Δεν υπάρχει φωτογραφία.'}</p>
                    </div>
                )}
            </div>

            <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between gap-3 px-4 pt-[max(1rem,env(safe-area-inset-top))] animate-in fade-in duration-300 sm:px-6">
                <div className="min-w-0 rounded-full bg-white px-5 py-2.5 shadow-[0_4px_20px_-6px_rgb(36_49_26/0.35)]">
                    <h3 id={titleId} className="truncate font-semibold leading-tight"><span className="sr-only">Φωτογραφία </span><SkuColorizedText sku={current.sku} suffix="" masterClassName="text-slate-900" /></h3>
                    {current.label || hasGallery ? (
                        <p className="truncate text-xs tabular-nums text-slate-500">{[current.label, hasGallery ? `${formatNumber(index + 1)} από ${formatNumber(items.length)}` : ''].filter(Boolean).join(' · ')}</p>
                    ) : null}
                </div>
                <button type="button" autoFocus aria-label="Κλείσιμο φωτογραφίας" onClick={close} className={`${ROUND} pointer-events-auto shrink-0`}><X size={22} aria-hidden /></button>
            </div>

            {hasGallery ? (
                <>
                    <button type="button" aria-label="Προηγούμενη φωτογραφία" {...hold} onClick={() => goTo(-1)} className={`${ROUND} absolute left-6 top-1/2 -translate-y-1/2 max-sm:hidden`}><ChevronLeft size={24} aria-hidden /></button>
                    <button type="button" aria-label="Επόμενη φωτογραφία" {...hold} onClick={() => goTo(1)} className={`${ROUND} absolute right-6 top-1/2 -translate-y-1/2 max-sm:hidden`}><ChevronRight size={24} aria-hidden /></button>
                </>
            ) : null}

            <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center gap-3 px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] animate-in fade-in slide-in-from-bottom-4 duration-300">
                {hasGallery ? (
                    <div className="ilios-no-scrollbar pointer-events-auto flex max-w-full gap-2 overflow-x-auto p-1">
                        {items.map((item, itemIndex) => (
                            <button
                                key={`${item.sku}-${itemIndex}`}
                                type="button"
                                onClick={() => setIndex(itemIndex)}
                                aria-label={`Φωτογραφία ${item.sku}`}
                                aria-current={itemIndex === index}
                                className={`grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-xl bg-white text-slate-300 outline-hidden transition-[box-shadow,opacity] focus-visible:ring-2 focus-visible:ring-laurel-600 ${itemIndex === index ? 'shadow-[0_0_0_2.5px_var(--color-laurel-600)]' : 'opacity-70 hover:opacity-100'}`}
                            >
                                {item.imageUrl ? <img src={item.imageUrl} alt="" className="h-full w-full object-cover" /> : <ImageIcon size={18} aria-hidden />}
                            </button>
                        ))}
                    </div>
                ) : null}
                <div className="pointer-events-auto flex items-center gap-1 rounded-full bg-white p-1 shadow-[0_4px_20px_-6px_rgb(36_49_26/0.35)]">
                    <button type="button" aria-label="Σμίκρυνση" title="Σμίκρυνση (−)" disabled={!canZoom || view.scale <= MIN_SCALE} onClick={() => zoomAt(view.scale / STEP)} className="grid h-11 w-11 place-items-center rounded-full text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-30"><Minus size={19} aria-hidden /></button>
                    <input type="range" aria-label="Ζουμ" min={MIN_SCALE} max={MAX_SCALE} step={0.05} value={view.scale} disabled={!canZoom} onChange={(event) => zoomAt(Number(event.target.value))} className="h-11 w-32 cursor-pointer accent-laurel-600 disabled:opacity-30 sm:w-48" />
                    <button type="button" aria-label="Μεγέθυνση" title="Μεγέθυνση (+)" disabled={!canZoom || view.scale >= MAX_SCALE} onClick={() => zoomAt(view.scale * STEP)} className="grid h-11 w-11 place-items-center rounded-full text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-30"><Plus size={19} aria-hidden /></button>
                    <button type="button" aria-label="Επαναφορά ζουμ" title="Επαναφορά (0)" disabled={!canZoom} onClick={() => setView(RESET_VIEW)} className="h-11 min-w-16 rounded-full px-3 text-sm font-semibold tabular-nums text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-30">{zoomPercent}%</button>
                </div>
                <p className="sr-only">Τροχός ή τσίμπημα για ζουμ, σύρσιμο για μετακίνηση, διπλό κλικ για εναλλαγή.</p>
            </div>
        </dialog>,
        document.body,
    );
}
