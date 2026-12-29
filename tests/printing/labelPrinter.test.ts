import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
vi.mock('../../lib/supabase', () => ({ supabase: {}, isLocalMode: false }));
import { createLabelPrinter, type LabelPrinterDependencies, type PrintJob } from '../../features/printing/labelPrinter';
import { LabelsError, normalizeTscConfig } from '../../features/printing/stations';
import type { PrintLabelItem } from '../../features/printing/printTypes';

const label = (sku: string, quantity = 1): PrintLabelItem => ({ product: { sku } as PrintLabelItem['product'], quantity, format: 'retail' });
const online = { profiles: { tsc: { enabled: true, online: true }, sato: { enabled: true, online: true } } };
const dropped = () => new LabelsError('Failed to fetch', false);

function setup(rpc: (action: string, args: any) => unknown, extra: Partial<LabelPrinterDependencies> = {}) {
    let clock = 0, ids = 0;
    const calls: [string, any][] = [];
    const held = new Set<object>();
    const printer = createLabelPrinter({
        rpc: (async (action: string, args: any = {}) => { calls.push([action, args]); return rpc(action, args); }) as LabelPrinterDependencies['rpc'],
        render: (item => {
            if (item.product.sku.startsWith('LONG')) throw Error('Πολύ μεγάλο κείμενο');
            return { bits: item.product.sku, count: item.quantity } as any;
        }),
        local: () => false, newVersion: async () => false,
        hold: (id, busy) => { if (busy) held.add(id); else held.delete(id); },
        sleep: async ms => { clock += ms; await new Promise(resolve => setImmediate(resolve)); },
        now: () => clock, uuid: () => `id-${++ids}`, ...extra,
    });
    const settle = async (test: (job?: PrintJob) => boolean) => {
        await vi.waitFor(() => { if (!test(printer.getSnapshot()[0])) throw Error(JSON.stringify(printer.getSnapshot())); }, { timeout: 3000, interval: 2 });
        return printer.getSnapshot()[0];
    };
    const problem = (kind: string) => settle(job => job?.problem?.kind === kind);
    const submits = () => calls.filter(([action]) => action === 'submit').map(([, args]) => args);
    return { printer, calls, held, settle, problem, submits, elapsed: () => clock };
}

describe('label printer', () => {
    it('delivers, holds back restarts only while working, and lets the user report missing labels', async () => {
        const t = setup(action => action === 'status' ? online : action === 'receipt' ? 'spooled' : null);
        t.printer.start([label('A', 3)]);
        expect(t.held.size).toBe(1);
        const job = await t.settle(j => j?.phase === 'done');
        expect(t.held.size).toBe(0);
        t.printer.reportMissing(job.id);
        await t.problem('notPrinted');
        expect(t.submits()).toHaveLength(1);
        t.printer.proceed(job.id);
        await t.settle(j => j?.phase === 'done');
        expect(t.submits().map(s => s.id)).toHaveLength(2);
        expect(new Set(t.submits().map(s => s.id)).size).toBe(2);
    });

    it('two prints at once do not disturb each other', async () => {
        const t = setup(action => action === 'status' ? online : action === 'receipt' ? 'spooled' : null);
        t.printer.start([label('A')]);
        t.printer.start([label('B')]);
        await vi.waitFor(() => expect(t.printer.getSnapshot().map(j => j.phase)).toEqual(['done', 'done']));
        expect(t.submits().map(s => s.pages[0].bits).sort()).toEqual(['A', 'B']);
    });

    it('survives dropped answers without sending a second job', async () => {
        let arrived: string | undefined, receipts = 0;
        const t = setup((action, args) => {
            if (action === 'status') return online;
            if (action === 'submit') { arrived = args.id; throw dropped(); }
            if (++receipts % 2) throw dropped();
            return receipts > 4 ? 'spooled' : arrived ? 'claimed' : null;
        });
        t.printer.start([label('A')]);
        await t.settle(j => j?.phase === 'done');
        expect(new Set(t.submits().map(s => s.id)).size).toBe(1);
    });

    it('keeps the receipt when the connection is lost, so checking again cannot print twice', async () => {
        let down = true;
        const t = setup(action => {
            if (action === 'status') return online;
            if (down) throw dropped();
            return action === 'receipt' ? 'spooled' : null;
        });
        t.printer.start([label('A')]);
        const job = await t.problem('lost');
        down = false;
        t.printer.proceed(job.id);
        await t.settle(j => j?.phase === 'done');
        expect(new Set(t.submits().map(s => s.id)).size).toBe(1);
    });

    it.each([
        ['the receipt check is refused', 'JWT expired', 'receipt'],
        ['the resubmission is refused', 'Offline', 'submit'],
    ])('keeps the first receipt when an answer is lost and then %s', async (_name, message, refusing) => {
        let arrived: string | undefined, hidden = true;
        const t = setup((action, args) => {
            if (action === 'status') return online;
            if (action === 'submit') {
                if (arrived && hidden) throw new LabelsError(message, true, 'P0001');
                arrived ??= args.id;
                if (hidden) throw dropped();
                return null;
            }
            if (hidden) { if (refusing === 'receipt') throw new LabelsError(message, true, 'PGRST301'); return null; }
            return args.id === arrived ? 'spooled' : null;
        });
        t.printer.start([label('A')]);
        const job = await t.problem('lost');
        t.printer.proceed(job.id);
        await t.problem('lost');
        hidden = false;
        t.printer.proceed(job.id);
        await t.settle(j => j?.phase === 'done');
        expect(new Set(t.submits().map(s => s.id))).toEqual(new Set([arrived]));
    });

    it('waits the full minute before calling a job expired, and longer while the PC is working', async () => {
        const waiting = setup(action => action === 'status' ? online : action === 'receipt' ? 'waiting' : null);
        waiting.printer.start([label('A')]);
        await waiting.problem('expired');
        expect(waiting.elapsed()).toBeGreaterThan(60_000);
        const claimed = setup(action => action === 'status' ? online : action === 'receipt' ? 'claimed' : null);
        claimed.printer.start([label('A')]);
        const job = await claimed.problem('stuck');
        claimed.printer.proceed(job.id);
        await claimed.problem('stuck');
        expect(claimed.submits()).toHaveLength(1);
        claimed.printer.sendAgain(job.id);
        await claimed.problem('stuck');
        expect(claimed.submits()).toHaveLength(2);
    });

    it('splits large batches after asking, and resumes from the part that failed', async () => {
        const state: Record<string, string> = {};
        let sent = 0;
        const t = setup((action, args) => {
            if (action === 'status') return online;
            if (action === 'submit') { state[args.id] = ++sent === 2 ? 'error' : 'spooled'; return null; }
            return state[args.id] ?? null;
        });
        t.printer.start([label('A', 700), label('B', 400)]);
        const asked = await t.problem('large');
        expect(t.submits()).toHaveLength(0);
        t.printer.proceed(asked.id);
        const failed = await t.problem('printer');
        expect(failed.delivered).toBe(500);
        t.printer.proceed(failed.id);
        await t.settle(j => j?.phase === 'done');
        expect(t.submits().map(s => s.pages.map((p: any) => [p.bits, p.count]))).toEqual([
            [['A', 500]], [['A', 200], ['B', 300]], [['A', 200], ['B', 300]], [['B', 100]],
        ]);
    });

    it('hands only the undelivered labels to the browser', async () => {
        let sent = 0; const state: Record<string, string> = {}; const browser = vi.fn();
        const t = setup((action, args) => {
            if (action === 'status') return online;
            if (action === 'submit') { state[args.id] = ++sent === 2 ? 'error' : 'spooled'; return null; }
            return state[args.id] ?? null;
        });
        t.printer.start([label('A', 600)], undefined, browser);
        t.printer.proceed((await t.problem('large')).id);
        t.printer.useBrowser((await t.problem('printer')).id);
        expect(browser).toHaveBeenCalledWith([label('A', 100)]);
        expect(t.printer.getSnapshot()).toHaveLength(0);
        expect(t.held.size).toBe(0);
    });

    it('names the labels that do not fit and prints the others', async () => {
        const t = setup(action => action === 'status' ? online : action === 'receipt' ? 'spooled' : null);
        t.printer.start([label('LONG1'), label('B', 2)]);
        const job = await t.problem('labels');
        expect(job.problem).toMatchObject({ labels: [{ code: 'LONG1' }], rest: 2 });
        t.printer.proceed(job.id);
        expect((await t.settle(j => j?.phase === 'done')).total).toBe(2);
        expect(t.submits()[0].pages).toEqual([{ bits: 'B', count: 2 }]);
    });

    it('chooses between browser and question by what the database actually said', async () => {
        const denied = vi.fn();
        setup(() => { throw new LabelsError('Access denied', true, 'P0001'); }).printer.start([label('A')], undefined, denied);
        await vi.waitFor(() => expect(denied).toHaveBeenCalled());
        const silent = vi.fn();
        const t = setup(() => { throw dropped(); });
        t.printer.start([label('A')], undefined, silent);
        await t.problem('connection');
        expect(silent).not.toHaveBeenCalled();
        const off = setup(() => ({ profiles: { tsc: { enabled: true, online: false } } }));
        off.printer.start([label('A')]);
        await off.problem('offline');
        const old = setup(() => online, { newVersion: async () => true });
        old.printer.start([label('A', 2)]);
        await old.problem('outdated');
    });

    it('maps refusals at submission', async () => {
        for (const [message, kind] of [['Offline', 'offline'], ['Rate limit', 'busy'], ['Invalid label', 'refused']]) {
            const t = setup(action => { if (action === 'status') return online; if (action === 'submit') throw new LabelsError(message, true, 'P0001'); return null; });
            t.printer.start([label('A')]);
            await t.problem(kind);
        }
    });
});

describe('label printer against the real queue functions', () => {
    let db: PGlite;
    const rpc = async (action: string, args: any = {}) => {
        try { return (await db.query<any>('select public.ilios_labels($1,$2::jsonb) r', [action, JSON.stringify(args)])).rows[0].r; }
        catch (error) { throw new LabelsError((error as Error).message, true, 'P0001'); }
    };
    const station = async (action: string, args: any = {}) =>
        (await db.query<any>("select public.ilios_station('secret',$1,$2::jsonb) r", [action, JSON.stringify(args)])).rows[0].r;
    beforeAll(async () => {
        db = new PGlite();
        await db.exec(`create role anon; create role authenticated; create schema auth; create schema private;
            create function auth.uid() returns uuid language sql as $$ select '30000000-0000-4000-8000-000000000001'::uuid $$;
            create function private.current_app_role() returns text language sql as $$ select 'admin'::text $$;
            create function private.inspection_session_active() returns boolean language sql as $$ select false $$;`);
        await db.exec(readFileSync('supabase/migrations/20261229170000_label_stations.sql', 'utf8'));
        await db.exec(readFileSync('supabase/migrations/20261229180000_label_tsc_tspl.sql', 'utf8'));
        await db.exec(`insert into private.label_profiles(model,mode64,enabled) values('tsc','x',true),('sato','x',true);
            insert into private.label_stations(fingerprint,title) values(encode(sha256(convert_to('secret','UTF8')),'hex'),'PC');`);
    }, 30_000);
    beforeEach(async () => { await db.exec('delete from private.label_jobs'); await station('poll', { devices: ['tsc'] }); });
    afterAll(() => db.close());
    const bits = 'A'.repeat(7680);
    const real = { render: () => ({ bits, count: 1 }) as any, uuid: () => crypto.randomUUID() };

    it('is printed exactly once when the answer to the submission is lost', async () => {
        let lose = true;
        const t = setup(async (action, args) => {
            const answer = await rpc(action, args);
            if (action === 'submit' && lose) { lose = false; throw dropped(); }
            return answer;
        }, real);
        t.printer.start([label('A', 4)]);
        await t.settle(j => j?.phase === 'waiting');
        const job = await station('poll', { devices: ['tsc'] });
        expect(job.pages).toEqual([{ bits, count: 4 }]);
        await station('finish', { id: job.id, state: 'spooled' });
        await t.settle(j => j?.phase === 'done');
        expect(await station('poll', { devices: ['tsc'] })).toEqual({});
    });

    it('after a printer error, trying again gives the station a fresh job', async () => {
        const t = setup(rpc, real);
        t.printer.start([label('A')]);
        await t.settle(j => j?.phase === 'waiting');
        const first = await station('poll', { devices: ['tsc'] });
        await station('finish', { id: first.id, state: 'error' });
        t.printer.proceed((await t.problem('printer')).id);
        await t.settle(j => j?.phase === 'waiting');
        const second = await station('poll', { devices: ['tsc'] });
        expect(second.id).not.toBe(first.id);
        await station('finish', { id: second.id, state: 'spooled' });
        await t.settle(j => j?.phase === 'done');
    });

    it('configures TSC TSPL settings, passes config to station, and isolates calibrate jobs from legacy stations', async () => {
        await rpc('configure', {
            model: 'tsc',
            config: { engine: 'tspl_pitch', gapMm: 2, pitchMm: 12.5, speed: 2, density: 11, shiftX: -4, shiftY: 2, direction: 1 },
        });
        const status = await rpc('status');
        expect(status.profiles.tsc.config).toEqual({
            engine: 'tspl_pitch', gapMm: 2, pitchMm: 12.5, speed: 2, density: 11, shiftX: -4, shiftY: 2, direction: 1,
        });

        // Calibrate job is ignored by legacy stations (without tspl: true) and claimed by TSPL-capable stations.
        const calId = await rpc('calibrate', { model: 'tsc' });
        expect(await station('poll', { devices: ['tsc'] })).toEqual({});
        const calJob = await station('poll', { devices: ['tsc'], tspl: true });
        expect(calJob.id).toBe(calId);
        expect(calJob.kind).toBe('calibrate');
        expect(calJob.config.engine).toBe('tspl_pitch');
        await station('finish', { id: calJob.id, state: 'spooled' });

        // Reverting to Windows driver is one configure call away.
        await rpc('configure', { model: 'tsc', config: { engine: 'driver' } });
        const reverted = await rpc('status');
        expect(reverted.profiles.tsc.config.engine).toBe('driver');
    });

    it('normalizes out-of-range TSC TSPL settings safely', () => {
        expect(normalizeTscConfig({ engine: 'tspl_pitch', pitchMm: 99, gapMm: -1, speed: 10, density: 50, shiftX: 500, shiftY: -500, direction: 0 }))
            .toEqual({ engine: 'tspl_pitch', pitchMm: 25, gapMm: 0.5, speed: 5, density: 15, shiftX: 80, shiftY: -40, direction: 0 });
    });
});
