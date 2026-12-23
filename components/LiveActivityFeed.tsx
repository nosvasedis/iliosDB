import { formatNumber } from '../utils/numberFormat';
/**
 * LiveActivityFeed — real-time "who did what" notification cards.
 *
 * Design notes:
 *  - Positioned bottom-left to not overlap the right-side SyncStatusIndicator.
 *  - Enter: slides in from the left with a spring-like cubic-bezier ease, fades
 *    in — all via inline style transitions (no animation
 *    library required, no tailwindcss-animate plugin needed).
 *  - Exit: slides back left with ease-in, fades out; the surrounding height
 *    wrapper collapses via CSS grid-template-rows to avoid layout jumps.
 *  - Progress bar: pure CSS transition from 100%→0% over 7 seconds; no setInterval.
 *  - Ink surface shared with the sync and update notices; one accent colour
 *    per event category, on the icon.
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useNotificationCorner } from './AppUpdateProvider';
import {
    X, ArrowRight, Layers, PauseCircle, PlayCircle,
    Truck, RotateCcw, ShoppingCart, Edit2, Send,
    CheckCircle, GitBranch, PackagePlus, PackageCheck, PackageX, Tags,
} from 'lucide-react';
import type { LiveActivityNotification, LiveActivityEventType } from '../hooks/useLiveActivity';

// ── Constants ────────────────────────────────────────────────────────────────
const EXPIRE_MS = 7000;
const EXIT_MS   = 300; // exit animation + height collapse duration

// ── Stage labels ─────────────────────────────────────────────────────────────
const STAGE_LABELS: Record<string, string> = {
    'Waxing':              'Κέρωμα',
    'Casting':             'Χύτευση',
    'Setting':             'Setting',
    'Polishing':           'Στίλβωση',
    'Assembly':            'Μοντάρισμα',
    'Labeling':            'Ετικέτα',
    'Ready':               'Έτοιμα',
    'Αναμονή Παραλαβής':  'Αν. Παραλαβής',
};
const stageLbl = (s?: string) => (s ? (STAGE_LABELS[s] ?? s) : '');

// ── Event metadata ────────────────────────────────────────────────────────────
// color: hex accent of the icon
// label: short category name shown under the main text
interface EventMeta { icon: React.ReactNode; color: string; label: string; }

export function getLiveActivityMeta(type: LiveActivityEventType): EventMeta {
    const sz = 15;
    switch (type) {
        case 'batch_moved':
            return { color: '#8b5cf6', label: 'Παραγωγή',   icon: <ArrowRight size={sz} /> };
        case 'batch_split':
            return { color: '#8b5cf6', label: 'Παραγωγή',   icon: <GitBranch size={sz} /> };
        case 'batch_bulk_moved':
            return { color: '#6366f1', label: 'Παραγωγή',   icon: <Layers size={sz} /> };
        case 'batch_labeling_complete':
            return { color: '#6366f1', label: 'Παραγωγή',   icon: <CheckCircle size={sz} /> };
        case 'batch_hold_on':
            return { color: '#f59e0b', label: 'Αναμονή',    icon: <PauseCircle size={sz} /> };
        case 'batch_hold_off':
            return { color: '#10b981', label: 'Παραγωγή',   icon: <PlayCircle size={sz} /> };
        case 'batch_dispatched':
            return { color: '#0ea5e9', label: 'Αποστολή',   icon: <Truck size={sz} /> };
        case 'batch_recalled':
            return { color: '#f97316', label: 'Επιστροφή',  icon: <RotateCcw size={sz} /> };
        case 'order_created':
            return { color: '#14b8a6', label: 'Παραγγελία', icon: <ShoppingCart size={sz} /> };
        case 'order_updated':
            return { color: '#06b6d4', label: 'Παραγγελία', icon: <Edit2 size={sz} /> };
        case 'order_sent_to_production':
            return { color: '#a78bfa', label: 'Παραγγελία', icon: <Send size={sz} /> };
        case 'order_reverted':
            return { color: '#64748b', label: 'Παραγγελία', icon: <RotateCcw size={sz} /> };
        case 'product_created':
            return { color: '#22c55e', label: 'SKU', icon: <PackagePlus size={sz} /> };
        case 'product_updated':
            return { color: '#84cc16', label: 'SKU', icon: <PackageCheck size={sz} /> };
        case 'product_deleted':
            return { color: '#ef4444', label: 'SKU', icon: <PackageX size={sz} /> };
        case 'product_renamed':
            return { color: '#0ea5e9', label: 'SKU', icon: <Tags size={sz} /> };
        case 'product_variant_created':
            return { color: '#10b981', label: 'Παραλλαγή', icon: <PackagePlus size={sz} /> };
        case 'product_variant_updated':
            return { color: '#65a30d', label: 'Παραλλαγή', icon: <PackageCheck size={sz} /> };
        case 'product_variant_deleted':
            return { color: '#f97316', label: 'Παραλλαγή', icon: <PackageX size={sz} /> };
        default:
            return { color: '#64748b', label: 'Ενέργεια',   icon: <CheckCircle size={sz} /> };
    }
}

// ── Action text ───────────────────────────────────────────────────────────────
export function getLiveActivityActionText(n: LiveActivityNotification): { line1: string; line2?: string } {
    const firstName = (n.userName || 'Κάποιος').split(' ')[0];
    const sku   = n.sku ?? '';
    const fullSku = `${sku}${n.variantSuffix || ''}`;
    const qty   = n.qty ? `${n.qty}×` : '';
    const to    = stageLbl(n.toStage);
    const from  = stageLbl(n.fromStage);
    const count = n.count ?? 0;

    switch (n.type) {
        case 'batch_moved':
            return {
                line1: `${firstName} μετακίνησε ${[qty, sku].filter(Boolean).join(' ')}`.trim(),
                line2: from ? `${from} → ${to}` : `→ ${to}`,
            };
        case 'batch_split':
            return {
                line1: `${firstName} χώρισε ${[qty, sku].filter(Boolean).join(' ')}`.trim(),
                line2: `→ ${to}`,
            };
        case 'batch_bulk_moved':
            return { line1: `${firstName} μετακίνησε ${formatNumber(count)} παρτίδες`, line2: `→ ${to}` };
        case 'batch_labeling_complete':
            return { line1: `${firstName} ολοκλήρωσε ${formatNumber(count)} ετικέτες`, line2: '→ Έτοιμα' };
        case 'batch_hold_on':
            return { line1: `${firstName} σε αναμονή: ${sku}`, line2: n.reason || undefined };
        case 'batch_hold_off':
            return { line1: `${firstName} αποδέσμευσε: ${sku}` };
        case 'batch_dispatched':
            return {
                line1: `${firstName} απέστειλε ${formatNumber(count)} παρτίδ${count === 1 ? 'α' : 'ες'}`,
                line2: 'στον Τεχνίτη',
            };
        case 'batch_recalled':
            return {
                line1: `${firstName} επέστρεψε ${formatNumber(count)} παρτίδ${count === 1 ? 'α' : 'ες'}`,
                line2: 'Αναμονή Αποστολής',
            };
        case 'order_created':
            return { line1: `${firstName} νέα παραγγελία`, line2: n.customerName };
        case 'order_updated':
            return { line1: `${firstName} επεξεργάστηκε παραγγελία`, line2: n.customerName };
        case 'order_sent_to_production':
            return { line1: `${firstName} → Παραγωγή`, line2: n.customerName };
        case 'order_reverted':
            return { line1: `${firstName} επαναφορά παραγγελίας`, line2: n.customerName };
        case 'product_created':
            return { line1: `${firstName} δημιούργησε SKU ${sku}` };
        case 'product_updated':
            return {
                line1: `${firstName} ενημέρωσε SKU ${sku}`,
                line2: count > 1 ? `${formatNumber(count)} παραλλαγές άλλαξαν` : undefined,
            };
        case 'product_deleted':
            return { line1: `${firstName} διέγραψε SKU ${sku}` };
        case 'product_renamed':
            return { line1: `${firstName} μετονόμασε SKU`, line2: `${n.oldSku || sku} -> ${n.newSku || sku}` };
        case 'product_variant_created':
            return { line1: `${firstName} δημιούργησε παραλλαγή ${fullSku}` };
        case 'product_variant_updated':
            return { line1: `${firstName} ενημέρωσε παραλλαγή ${fullSku}` };
        case 'product_variant_deleted':
            return { line1: `${firstName} διέγραψε παραλλαγή ${fullSku}` };
        default:
            return { line1: `${firstName} έκανε αλλαγή` };
    }
}

// ── Relative time ──────────────────────────────────────────────────────────────
function useRelativeTime(ts: number): string {
    const [label, setLabel] = useState('μόλις τώρα');
    useEffect(() => {
        const tick = () => {
            const s = Math.floor((Date.now() - ts) / 1000);
            setLabel(s < 5 ? 'μόλις τώρα' : `${formatNumber(s)}δ πριν`);
        };
        tick();
        const id = setInterval(tick, 5000);
        return () => clearInterval(id);
    }, [ts]);
    return label;
}

// ── Draining progress bar ─────────────────────────────────────────────────────
// Uses a single CSS `width` transition (100% → 0%) started after the first
// paint via double-RAF. No setInterval, perfectly GPU-smooth.
function ProgressBar() {
    const [started, setStarted] = useState(false);
    useEffect(() => {
        let raf2: number;
        const raf1 = requestAnimationFrame(() => {
            raf2 = requestAnimationFrame(() => setStarted(true));
        });
        return () => { cancelAnimationFrame(raf1); cancelAnimationFrame(raf2); };
    }, []);
    return (
        <div
            className="absolute bottom-0 left-0 right-0 overflow-hidden"
            style={{ height: 2 }}
        >
            <div
                style={{
                    height: '100%',
                    width: started ? '0%' : '100%',
                    backgroundColor: 'rgba(255,255,255,0.3)',
                    transition: started ? `width ${EXPIRE_MS}ms linear` : 'none',
                }}
            />
        </div>
    );
}

// ── Single card ────────────────────────────────────────────────────────────────
// Enter: translates from left + fades in (spring cubic-bezier)
// Exit:  translates back left + fades out (ease-in)
// Height collapse handled by the wrapper grid trick in the feed.
interface CardProps {
    notification: LiveActivityNotification & { isExiting: boolean };
    onDismiss: (id: string) => void;
}

function ActivityCard({ notification: n, onDismiss }: CardProps) {
    const [entered, setEntered] = useState(false);
    const meta           = getLiveActivityMeta(n.type);
    const { line1, line2 } = getLiveActivityActionText(n);
    const timeLabel      = useRelativeTime(n.receivedAt);

    // Trigger enter on next paint so the initial invisible state is painted first
    useEffect(() => {
        const raf = requestAnimationFrame(() => setEntered(true));
        return () => cancelAnimationFrame(raf);
    }, []);

    const visible = entered && !n.isExiting;

    return (
        // Outer: handles opacity + translate + scale (enter/exit)
        <div
            style={{
                opacity:   visible ? 1 : 0,
                transform: visible
                    ? 'translateX(0px)'
                    : n.isExiting
                    ? 'translateX(-12px)'
                    : 'translateX(-12px)',
                transition: n.isExiting
                    ? `opacity ${EXIT_MS}ms ease-in, transform ${EXIT_MS}ms ease-in`
                    : 'opacity 380ms cubic-bezier(0.16,1,0.3,1), transform 380ms cubic-bezier(0.16,1,0.3,1)',
            }}
        >
            {/* Same ink surface as the sync and update notices; the event colour stays on the icon only. */}
            <div
                className="relative flex w-85 max-w-[calc(100vw-32px)] items-start gap-3 overflow-hidden rounded-xl border border-white/15 bg-ink py-2.5 pl-3 pr-2 shadow-lg"
            >
                {/* Category icon */}
                <div
                    className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-white/10"
                    style={{ color: meta.color }}
                    aria-hidden="true"
                >
                    {meta.icon}
                </div>

                {/* Text block */}
                <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold leading-snug text-white">{line1}</p>
                    {line2 && <p className="truncate text-xs leading-snug text-white/75">{line2}</p>}
                    <p className="mt-0.5 text-[11px] text-white/60">{meta.label} · {timeLabel}</p>
                </div>

                {/* Dismiss × */}
                <button
                    type="button"
                    onClick={() => onDismiss(n.eventId)}
                    className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-white/60 transition-colors hover:bg-white/10 hover:text-white"
                    aria-label="Κλείσιμο"
                >
                    <X size={14} aria-hidden />
                </button>

                {/* Draining progress bar */}
                <ProgressBar />
            </div>
        </div>
    );
}

// ── Feed container ─────────────────────────────────────────────────────────────
// Keeps a local `displayItems` list so exiting notifications remain in the DOM
// long enough for their exit animation to complete, then are truly removed.
// The height wrapper uses the CSS grid-template-rows trick to collapse cleanly.

type DisplayItem = LiveActivityNotification & { isExiting: boolean };

interface LiveActivityFeedProps {
    notifications: LiveActivityNotification[];
    onDismiss: (id: string) => void;
}

export const LiveActivityFeed: React.FC<LiveActivityFeedProps> = ({ notifications, onDismiss }) => {
    const corner = useNotificationCorner();
    const [displayItems, setDisplayItems] = useState<DisplayItem[]>([]);
    // Per-item removal timers — keyed by eventId
    const removeTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

    // Sync incoming notifications into local displayItems
    useEffect(() => {
        setDisplayItems(prev => {
            const incomingIds = new Set(notifications.map(n => n.eventId));
            const prevMap     = new Map(prev.map(i => [i.eventId, i]));

            // Mark items that disappeared from notifications as exiting
            const next = prev.map(item =>
                !incomingIds.has(item.eventId) && !item.isExiting
                    ? (() => {
                          // Schedule removal after exit animation
                          if (!removeTimers.current.has(item.eventId)) {
                              const t = setTimeout(() => {
                                  setDisplayItems(d => d.filter(di => di.eventId !== item.eventId));
                                  removeTimers.current.delete(item.eventId);
                              }, EXIT_MS + 60);
                              removeTimers.current.set(item.eventId, t);
                          }
                          return { ...item, isExiting: true };
                      })()
                    : item
            );

            // Append brand-new notifications
            const added: DisplayItem[] = notifications
                .filter(n => !prevMap.has(n.eventId))
                .map(n => ({ ...n, isExiting: false }));

            return [...next, ...added];
        });
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [notifications]);

    // Clean up pending timers on unmount
    useEffect(() => {
        const timers = removeTimers.current;
        return () => timers.forEach(t => clearTimeout(t));
    }, []);

    const handleDismiss = useCallback((eventId: string) => {
        // Immediately mark as exiting locally — the hook's dismiss will remove
        // it from the notifications prop, which will also trigger marking it
        // exiting via the effect above, but we want instant visual feedback.
        setDisplayItems(prev =>
            prev.map(i => i.eventId === eventId ? { ...i, isExiting: true } : i)
        );
        if (!removeTimers.current.has(eventId)) {
            const t = setTimeout(() => {
                setDisplayItems(d => d.filter(di => di.eventId !== eventId));
                removeTimers.current.delete(eventId);
            }, EXIT_MS + 60);
            removeTimers.current.set(eventId, t);
        }
        onDismiss(eventId);
    }, [onDismiss]);

    if (displayItems.length === 0) return null;

    const content = (
        <div
            className={corner ? 'flex flex-col pointer-events-none print:hidden' : 'fixed bottom-4 left-4 z-250 flex flex-col pointer-events-none print:hidden'}
            style={{ gap: 0 }} // gaps handled inside each height-wrapper
        >
            {displayItems.map(item => (
                // Height-collapse wrapper: CSS grid trick so stacked cards don't
                // jump when a card exits — the space smoothly collapses away.
                <div
                    key={item.eventId}
                    className="pointer-events-auto"
                    style={{
                        display: 'grid',
                        gridTemplateRows: item.isExiting ? '0fr' : '1fr',
                        transition: `grid-template-rows ${EXIT_MS}ms ease-in`,
                    }}
                >
                    <div style={{ overflow: 'hidden', minHeight: 0 }}>
                        {/* Bottom padding provides the visual gap between stacked cards */}
                        <div style={{ paddingBottom: 8 }}>
                            <ActivityCard notification={item} onDismiss={handleDismiss} />
                        </div>
                    </div>
                </div>
            ))}
        </div>
    );
    return corner ? createPortal(content, corner) : content;
};
