import { supabase } from '../../lib/supabase';
import type { ThermalModel } from './thermal';

export type StationStatus = {
    profiles: Record<ThermalModel, { enabled: boolean; online: boolean }>;
    stations: { fingerprint: string; title: string; seen: string; devices: ThermalModel[] }[] | null;
    jobs: { id: string; state: string; created: string; model: ThermalModel; copies: number }[] | null;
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
