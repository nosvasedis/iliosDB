import { supabase } from '../../lib/supabase';
import type { ThermalModel } from './thermal';

export type TscEngine = 'driver' | 'tspl_gap' | 'tspl_pitch';

export interface TscConfig {
    engine: TscEngine;
    gapMm: number;
    pitchMm: number;
    speed: number;
    density: number;
    shiftX: number;
    shiftY: number;
    direction: 0 | 1;
}

export const DEFAULT_TSC_CONFIG: TscConfig = {
    engine: 'driver',
    gapMm: 2.5,
    pitchMm: 12.5,
    speed: 2,
    density: 10,
    shiftX: 0,
    shiftY: 0,
    direction: 1,
};

export function normalizeTscConfig(raw?: Partial<TscConfig> | null): TscConfig {
    const engine: TscEngine = raw?.engine === 'tspl_gap' || raw?.engine === 'tspl_pitch' ? raw.engine : 'driver';
    const num = (v: unknown, fallback: number, min: number, max: number) => {
        const n = typeof v === 'number' ? v : Number(v);
        if (!Number.isFinite(n)) return fallback;
        return Math.min(max, Math.max(min, n));
    };
    return {
        engine,
        gapMm: Number(num(raw?.gapMm, DEFAULT_TSC_CONFIG.gapMm, 0.5, 10).toFixed(2)),
        pitchMm: Number(num(raw?.pitchMm, DEFAULT_TSC_CONFIG.pitchMm, 8, 25).toFixed(2)),
        speed: Number(num(raw?.speed, DEFAULT_TSC_CONFIG.speed, 1.5, 5).toFixed(1)),
        density: Math.round(num(raw?.density, DEFAULT_TSC_CONFIG.density, 1, 15)),
        shiftX: Math.round(num(raw?.shiftX, DEFAULT_TSC_CONFIG.shiftX, -80, 80)),
        shiftY: Math.round(num(raw?.shiftY, DEFAULT_TSC_CONFIG.shiftY, -40, 40)),
        direction: raw?.direction === 0 ? 0 : 1,
    };
}

export type StationStatus = {
    profiles: Record<ThermalModel, { enabled: boolean; online: boolean; config?: Partial<TscConfig> }>;
    stations: { fingerprint: string; title: string; seen: string; devices: ThermalModel[] }[] | null;
    jobs: { id: string; state: string; created: string; model: ThermalModel; kind?: 'print' | 'calibrate'; copies: number }[] | null;
};

/** `refused`: the database answered no. Otherwise the request may or may not have arrived. */
export class LabelsError extends Error {
    constructor(message: string, readonly refused: boolean, readonly code = '') { super(message); }
}

export async function labelsRpc<T = StationStatus>(action: string, args = {}): Promise<T> {
    const controller = new AbortController();
    // A phone on a slow line can need a while to upload a large batch.
    const timeout = setTimeout(() => controller.abort(), action === 'submit' ? 60000 : 12000);
    try {
        const { data, error, status } = await supabase.rpc('ilios_labels', { action, args }).abortSignal(controller.signal);
        if (error) throw new LabelsError(error.message, status >= 400 && status < 500 && status !== 408 && status !== 429, error.code);
        return data as T;
    } finally { clearTimeout(timeout); }
}
