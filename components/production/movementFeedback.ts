export const MOVEMENT_FEEDBACK_LABEL = 'Μετακινείται...';

export const MOVEMENT_SURFACE_CLASS =
    'ring-2 ring-emerald-500/60 overflow-hidden';

export const MOVEMENT_CARD_SHIMMER_CLASS =
    "after:content-[''] after:absolute after:inset-x-0 after:top-0 after:h-0.5 after:bg-emerald-500 after:animate-pulse";

export const MOVEMENT_STAGE_SURFACE_CLASS =
    'ring-2 ring-emerald-500/40';

export const MOVEMENT_PROGRESS_BAR_CLASS =
    'absolute inset-x-0 bottom-0 h-0.5 bg-emerald-500 animate-pulse';

export const MOVEMENT_OVERLAY_CLASS =
    'absolute inset-0 rounded-[inherit] bg-white/70 z-20 flex items-start justify-center pointer-events-auto cursor-wait';

export const MOVEMENT_BADGE_CLASS =
    'flex items-center gap-1.5 bg-emerald-700 text-white text-xs font-semibold px-2.5 py-1 rounded-full';

export function getMovementSurfaceClass(isMoving: boolean): string {
    return isMoving ? `${MOVEMENT_SURFACE_CLASS} ${MOVEMENT_CARD_SHIMMER_CLASS}` : '';
}

export function getMovementStageSurfaceClass(isMoving: boolean): string {
    return isMoving ? MOVEMENT_STAGE_SURFACE_CLASS : '';
}

export function getMovementProgressPercent(completedCount: number, totalCount: number): number {
    if (totalCount <= 0) return 0;
    const percent = Math.round((completedCount / totalCount) * 100);
    return Math.max(0, Math.min(100, percent));
}
