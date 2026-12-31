import { isLocalMode } from '../../lib/supabase';
import { appUpdates } from '../../lib/appUpdates';
import type { PricingSettings } from '../../utils/pricingRules';
import type { PrintLabelItem } from './printTypes';
import type { RetailRoll } from './retailRolls';
import { currentRetailRoll, labelsRpc, LabelsError } from './stations';
import { routeLabels, thermalLabel, type ThermalModel } from './thermal';

/** The database takes up to this many labels in one submission. */
export const LABELS_PER_PART = 500;
/** A waiting job expires after 60 seconds in the database, so after this it can no longer be printed. */
const EXPIRED_MS = 65_000;
const STUCK_MS = 180_000;
const SILENT_MS = 45_000;
const POLL_MS = 1500;

export type PrintPhase = 'checking' | 'sending' | 'waiting' | 'printing' | 'done' | 'problem';

export type PrintProblem =
    // Questions before anything is sent.
    | { kind: 'large' }
    | { kind: 'outdated' }
    | { kind: 'labels'; labels: { code: string; reason: string }[]; rest: number }
    // Certainly nothing was printed.
    | { kind: 'connection' }
    | { kind: 'offline' }
    | { kind: 'busy' }
    | { kind: 'expired' }
    | { kind: 'refused'; detail: string }
    // Labels may have come out.
    | { kind: 'printer' }
    | { kind: 'lost' }
    | { kind: 'stuck' }
    | { kind: 'notPrinted' };

export interface PrintJob {
    id: string;
    model: ThermalModel;
    title: string;
    total: number;
    /** Labels already handed over by earlier parts. */
    delivered: number;
    part: number;
    parts: number;
    phase: PrintPhase;
    problem?: PrintProblem;
    /** The window is folded away; the notification brings it back. */
    folded: boolean;
    canUseBrowser: boolean;
}

interface Part { items: PrintLabelItem[]; pages: { bits: string; count: number }[]; count: number }
interface Running extends PrintJob {
    items: PrintLabelItem[];
    settings?: PricingSettings;
    openBrowser?: (items: PrintLabelItem[]) => void;
    work?: Part[];
    receipt?: string;
    /** The current receipt was sent and never refused, so the database may already know it. */
    tried: boolean;
    largeAccepted: boolean;
    versionAccepted: boolean;
}

export interface LabelPrinterDependencies {
    rpc: typeof labelsRpc;
    render: typeof thermalLabel;
    roll: () => Promise<RetailRoll>;
    local: () => boolean;
    newVersion: () => Promise<boolean>;
    hold: (id: object, busy: boolean) => void;
    sleep: (ms: number) => Promise<void>;
    now: () => number;
    uuid: () => string;
}

class Stop extends Error { constructor(readonly problem: PrintProblem) { super(problem.kind); } }

const codeOf = (item: PrintLabelItem) => item.product.sku + (item.variant?.suffix ?? '');
const countOf = (items: PrintLabelItem[]) => items.reduce((sum, item) => sum + item.quantity, 0);
const refused = (error: unknown): error is LabelsError => error instanceof LabelsError && error.refused;

function splitIntoParts(rendered: { item: PrintLabelItem; bits: string }[]): Part[] {
    const parts: Part[] = [];
    for (const { item, bits } of rendered) {
        let left = item.quantity;
        while (left > 0) {
            let part = parts[parts.length - 1];
            if (!part || part.count === LABELS_PER_PART) parts.push(part = { items: [], pages: [], count: 0 });
            const count = Math.min(left, LABELS_PER_PART - part.count);
            part.items.push({ ...item, quantity: count });
            part.pages.push({ bits, count });
            part.count += count;
            left -= count;
        }
    }
    return parts;
}

/** Sends labels to the USB stations. Owns every job until it is delivered or the user lets it go. */
export function createLabelPrinter(deps: LabelPrinterDependencies) {
    const jobs = new Map<string, Running>();
    const listeners = new Set<() => void>();
    let snapshot: readonly PrintJob[] = [];

    const publish = () => {
        snapshot = [...jobs.values()].map(({ id, model, title, total, delivered, part, parts, phase, problem, folded, canUseBrowser }) =>
            ({ id, model, title, total, delivered, part, parts, phase, problem, folded, canUseBrowser }));
        listeners.forEach(listener => listener());
    };
    const update = (job: Running, patch: Partial<Running>) => {
        if (!Object.entries(patch).some(([key, value]) => job[key as keyof Running] !== value)) return;
        Object.assign(job, patch);
        deps.hold(job, jobs.has(job.id) && job.phase !== 'done');
        publish();
    };
    const close = (id: string) => {
        const job = jobs.get(id);
        if (!job) return;
        jobs.delete(id);
        deps.hold(job, false);
        publish();
    };
    const toBrowser = (job: Running) => {
        const items = job.work ? job.work.slice(job.part).flatMap(part => part.items) : job.items;
        close(job.id);
        job.openBrowser?.(items);
    };

    /** Returns false when these labels belong to the browser's own printing. */
    async function prepare(job: Running): Promise<boolean> {
        update(job, { phase: 'checking' });
        let profile;
        try { profile = (await deps.rpc('status')).profiles?.[job.model]; }
        catch (error) {
            // Accounts without access to the stations, and databases without them, print from the browser.
            if (refused(error) && (error.message === 'Access denied' || ['PGRST202', '42501'].includes(error.code))) return false;
            throw new Stop({ kind: 'connection' });
        }
        if (!profile?.enabled) return false;
        if (!profile.online) throw new Stop({ kind: 'offline' });
        if (job.total > LABELS_PER_PART && !job.largeAccepted) throw new Stop({ kind: 'large' });
        // The browser draws the dots, so a tab left open can still have an older layout.
        if (job.model === 'tsc' && job.total > 1 && !job.versionAccepted && await deps.newVersion()) throw new Stop({ kind: 'outdated' });

        let roll: RetailRoll | undefined;
        if (job.model === 'tsc') {
            // Guessing the roll would ruin the whole batch.
            try { roll = await deps.roll(); } catch { throw new Stop({ kind: 'connection' }); }
        }
        const rendered: { item: PrintLabelItem; bits: string }[] = [];
        const faulty: { code: string; reason: string }[] = [];
        for (const item of job.items) {
            try { rendered.push({ item, bits: deps.render(item, job.settings, roll).bits }); }
            catch (error) { faulty.push({ code: codeOf(item), reason: error instanceof Error ? error.message : 'Δεν σχεδιάστηκε η ετικέτα.' }); }
        }
        if (faulty.length) {
            const good = rendered.map(({ item }) => item);
            throw Object.assign(new Stop({ kind: 'labels', labels: faulty, rest: countOf(good) }), { good });
        }
        const work = splitIntoParts(rendered);
        update(job, { work, parts: work.length });
        return true;
    }

    /** Sending the same receipt twice is harmless: the database keeps the first. A lost answer never prints twice. */
    async function submit(job: Running, part: Part) {
        update(job, { phase: 'sending' });
        job.receipt ??= deps.uuid();
        for (let attempt = 1; attempt <= 4; attempt++) {
            let asking: 'receipt' | 'submit' = 'receipt';
            const unanswered = job.tried;
            try {
                if (job.tried && await deps.rpc<string | null>('receipt', { id: job.receipt })) return;
                asking = 'submit';
                job.tried = true;
                await deps.rpc('submit', { model: job.model, id: job.receipt, pages: part.pages });
                return;
            } catch (error) {
                // The receipt is kept whatever the answer. A refusal settles only the first submission: a refused receipt
                // check, or a refusal after an unanswered submission, says nothing about labels already on their way.
                if (refused(error) && asking === 'submit') {
                    if (unanswered) throw new Stop({ kind: 'lost' });
                    // Nothing was stored under this receipt, so the next attempt starts clean with the same one.
                    job.tried = false;
                    if (error.message === 'Offline') throw new Stop({ kind: 'offline' });
                    if (error.message === 'Rate limit') throw new Stop({ kind: 'busy' });
                    throw new Stop({ kind: 'refused', detail: error.message });
                }
                if (attempt < 4) await deps.sleep(POLL_MS * attempt);
            }
        }
        throw new Stop({ kind: 'lost' });
    }

    async function watch(job: Running) {
        const since = deps.now();
        let heard = since;
        let claimed: number | undefined;
        const over = (kind: 'expired' | 'printer') => {
            job.receipt = undefined;
            job.tried = false;
            return new Stop({ kind });
        };
        for (;;) {
            await deps.sleep(POLL_MS);
            let state: string | null;
            // One dropped request says nothing about the printer.
            try { state = await deps.rpc<string | null>('receipt', { id: job.receipt }); }
            catch {
                if (deps.now() - heard > SILENT_MS) throw new Stop({ kind: 'lost' });
                continue;
            }
            heard = deps.now();
            if (state === 'spooled') return;
            if (state === 'error') throw over('printer');
            if (state === 'expired') throw over('expired');
            if (state === 'claimed') {
                claimed ??= heard;
                update(job, { phase: 'printing' });
                if (heard - claimed > STUCK_MS) throw new Stop({ kind: 'stuck' });
            } else if (state === 'waiting') {
                update(job, { phase: 'waiting' });
                if (heard - since > EXPIRED_MS) throw over('expired');
            } else throw new Stop({ kind: 'lost' });
        }
    }

    async function run(job: Running) {
        update(job, { problem: undefined, folded: false });
        try {
            if (!job.work && !await prepare(job)) { toBrowser(job); return; }
            const work = job.work!;
            while (job.part < work.length) {
                await submit(job, work[job.part]);
                await watch(job);
                job.receipt = undefined;
                job.tried = false;
                update(job, { part: job.part + 1, delivered: job.delivered + work[job.part].count });
            }
            update(job, { phase: 'done' });
        } catch (error) {
            const problem: PrintProblem = error instanceof Stop ? error.problem
                : job.tried ? { kind: 'lost' }
                : { kind: 'refused', detail: error instanceof Error ? error.message : '' };
            if (problem.kind === 'labels') good.set(job, (error as Stop & { good: PrintLabelItem[] }).good);
            update(job, { phase: 'problem', problem });
        }
    }
    const good = new WeakMap<Running, PrintLabelItem[]>();
    const stopped = (id: string) => {
        const job = jobs.get(id);
        return job?.phase === 'problem' ? job : undefined;
    };

    return {
        subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
        getSnapshot: () => snapshot,
        /** `openBrowser` receives whatever has to be printed by the browser instead. */
        start(items: PrintLabelItem[], settings?: PricingSettings, openBrowser?: (items: PrintLabelItem[]) => void) {
            const wanted = items.filter(item => item.quantity > 0);
            if (!wanted.length) return;
            const model = routeLabels(wanted);
            if (!model || deps.local()) { openBrowser?.(wanted); return; }
            const others = new Set(wanted.map(codeOf)).size - 1;
            const job: Running = {
                id: deps.uuid(), model, items: wanted, settings, openBrowser, canUseBrowser: !!openBrowser,
                title: codeOf(wanted[0]) + (others > 0 ? ` και ${others} ακόμη` : ''), total: countOf(wanted), delivered: 0,
                part: 0, parts: 1, phase: 'checking', folded: false, tried: false, largeAccepted: false, versionAccepted: false,
            };
            jobs.set(job.id, job);
            deps.hold(job, true);
            publish();
            void run(job);
        },
        /** The main answer to the problem on screen: try again, go on, or look again. */
        proceed(id: string) {
            const job = stopped(id);
            if (!job) return;
            if (job.problem?.kind === 'large') job.largeAccepted = true;
            if (job.problem?.kind === 'outdated') job.versionAccepted = true;
            if (job.problem?.kind === 'labels') {
                job.items = good.get(job) ?? job.items;
                job.total = countOf(job.items);
            }
            if (job.problem?.kind === 'notPrinted') { job.part = 0; job.delivered = 0; }
            void run(job);
        },
        /** Gives up on an unanswered submission and sends those labels as a new one. */
        sendAgain(id: string) {
            const job = stopped(id);
            if (!job) return;
            job.receipt = undefined;
            job.tried = false;
            void run(job);
        },
        useBrowser(id: string) { const job = stopped(id); if (job) toBrowser(job); },
        /** Windows took the labels but the user says that none came out. */
        reportMissing(id: string) {
            const job = jobs.get(id);
            if (job?.phase === 'done') update(job, { phase: 'problem', problem: { kind: 'notPrinted' }, folded: false, part: 0 });
        },
        fold(id: string) { const job = stopped(id); if (job) update(job, { folded: true }); },
        unfold(id: string) { const job = stopped(id); if (job) update(job, { folded: false }); },
        close,
        isOnline: (model: ThermalModel) => deps.rpc('status').then(status => !!status.profiles?.[model]?.online, () => false),
    };
}

export const labelPrinter = createLabelPrinter({
    rpc: labelsRpc,
    render: thermalLabel,
    roll: currentRetailRoll,
    local: () => isLocalMode,
    newVersion: async () => { await appUpdates.check(true); return !!appUpdates.getSnapshot().availableBuildId; },
    hold: (id, busy) => appUpdates.setBlocker(id, busy ? { label: 'Εκτύπωση ετικετών', busy } : undefined),
    sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
    // Not the wall clock: a corrected computer time must not declare a waiting job expired.
    now: () => performance.now(),
    uuid: () => crypto.randomUUID(),
});
