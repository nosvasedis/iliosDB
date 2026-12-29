import React, { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle, HelpCircle, Printer, RotateCcw, Unplug, WifiOff, X, type LucideIcon } from 'lucide-react';
import { appUpdates } from '../../lib/appUpdates';
import { labelPrinter, LABELS_PER_PART, type PrintJob } from '../../features/printing/labelPrinter';
import { printerNames } from '../../features/printing/thermal';
import { formatCount, formatNumber } from '../../utils/numberFormat';
import { useUI } from '../UIProvider';
import { Button, DIALOG, IconButton, OVERLAY, StatusPill } from '../ui/kit';

const labels = (count: number) => formatCount(count, 'καρτελάκι', 'καρτελάκια');
const noticeId = (id: string) => `label-print-${id}`;

interface Explanation {
    icon: LucideIcon;
    tone: 'question' | 'warning' | 'danger';
    title: string;
    text: string;
    /** What to look at before pressing the main button. */
    steps?: string[];
    /** What the user most wants to know: can something come out twice? */
    printed: 'none' | 'maybe' | null;
    proceed: string;
}

export function explainPrintProblem(job: PrintJob, online = false): Explanation {
    const printer = printerNames[job.model];
    const rest = job.total - job.delivered;
    const problem = job.problem!;
    const retry = 'Προσπάθεια ξανά';
    switch (problem.kind) {
        case 'large': return {
            icon: HelpCircle, tone: 'question', printed: null, title: `Να τυπωθούν ${labels(job.total)};`,
            text: `Θα σταλούν σε ${formatNumber(Math.ceil(job.total / LABELS_PER_PART))} μέρη, το ένα μετά το άλλο. Έλεγξε ότι το ρολό φτάνει.`,
            proceed: 'Εκτύπωση όλων',
        };
        case 'outdated': return {
            icon: HelpCircle, tone: 'question', printed: null, title: 'Υπάρχει νεότερη έκδοση',
            text: 'Η διάταξη στα καρτελάκια μπορεί να έχει αλλάξει. Ενημέρωσε πρώτα την εφαρμογή ή τύπωσε με την έκδοση που έχεις ανοιχτή.',
            proceed: 'Εκτύπωση έτσι',
        };
        case 'labels': return {
            icon: AlertTriangle, tone: 'warning', printed: null,
            title: problem.labels.length === 1 ? 'Ένας κωδικός δεν χωράει στην ετικέτα' : `${formatNumber(problem.labels.length)} κωδικοί δεν χωράνε στην ετικέτα`,
            text: problem.rest ? 'Μπορείς να τυπώσεις τα υπόλοιπα τώρα και να διορθώσεις το κείμενο αργότερα.' : 'Διόρθωσε το κείμενο της ετικέτας και στείλε ξανά.',
            proceed: problem.rest ? `Εκτύπωση υπολοίπων (${formatNumber(problem.rest)})` : '',
        };
        case 'connection': return {
            icon: WifiOff, tone: 'warning', printed: 'none', title: 'Δεν υπάρχει σύνδεση',
            text: 'Δεν μπορέσαμε να ρωτήσουμε αν ο εκτυπωτής είναι έτοιμος. Έλεγξε το Internet σε αυτή τη συσκευή.', proceed: retry,
        };
        case 'offline': return online ? {
            icon: Printer, tone: 'question', printed: 'none', title: 'Ο εκτυπωτής συνδέθηκε',
            text: `Ο ${printer} είναι έτοιμος. Μπορείς να στείλεις τα καρτελάκια.`, proceed: 'Εκτύπωση τώρα',
        } : {
            icon: Unplug, tone: 'warning', printed: 'none', title: 'Ο εκτυπωτής δεν απαντά',
            text: `Ο ${printer} είναι εκτός σύνδεσης. Θα σου πούμε εδώ μόλις συνδεθεί.`,
            steps: ['Ο εκτυπωτής είναι αναμμένος και το USB στη θέση του.', 'Το PC του εκτυπωτή είναι ανοιχτό, με ενεργό χρήστη Windows και Internet.', 'Αν τυπώνει τώρα μεγάλη παρτίδα, περίμενε να τελειώσει.'],
            proceed: retry,
        };
        case 'busy': return {
            icon: AlertTriangle, tone: 'warning', printed: 'none', title: 'Πολλές εκτυπώσεις μαζί',
            text: 'Στάλθηκαν πολλές εκτυπώσεις μέσα σε ένα λεπτό. Περίμενε λίγο και δοκίμασε ξανά.', proceed: retry,
        };
        case 'expired': return {
            icon: Unplug, tone: 'warning', printed: 'none', title: 'Το PC δεν παρέλαβε την εκτύπωση',
            text: 'Πέρασε ένα λεπτό χωρίς απάντηση και η αποστολή ακυρώθηκε. Μπορείς να στείλεις ξανά χωρίς να βγουν διπλά.',
            steps: ['Το PC του εκτυπωτή είναι ανοιχτό και έχει Internet.'], proceed: retry,
        };
        case 'refused': return {
            icon: AlertTriangle, tone: 'danger', printed: 'none', title: 'Η εκτύπωση δεν στάλθηκε',
            text: 'Κάτι δεν έγινε δεκτό. Δοκίμασε ξανά και, αν επιμένει, δείξε το παρακάτω μήνυμα στον διαχειριστή.', steps: problem.detail ? [problem.detail] : undefined, proceed: retry,
        };
        case 'printer': return {
            icon: AlertTriangle, tone: 'danger', printed: 'maybe', title: 'Σφάλμα στον εκτυπωτή',
            text: `Το PC παρέλαβε τα καρτελάκια, αλλά ο ${printer} σταμάτησε.`,
            steps: ['Υπάρχει χαρτί και το καπάκι είναι κλειστό.', 'Ο εκτυπωτής είναι αναμμένος και το USB στη θέση του.', `Αν βγήκαν κάποια, η νέα αποστολή θα τυπώσει ξανά και ${rest === 1 ? 'το' : 'τα'} ${formatNumber(rest)}.`],
            proceed: 'Εκτύπωση ξανά',
        };
        case 'lost': return {
            icon: WifiOff, tone: 'warning', printed: 'maybe', title: 'Χάθηκε η σύνδεση στη μέση',
            text: 'Δεν ξέρουμε ακόμη αν τα καρτελάκια έφτασαν. Ο έλεγχος δεν στέλνει διπλά: συνεχίζει από εκεί που έμεινε.', proceed: 'Έλεγχος και συνέχεια',
        };
        case 'stuck': return {
            icon: AlertTriangle, tone: 'warning', printed: 'maybe', title: 'Αργεί να απαντήσει ο εκτυπωτής',
            text: 'Το PC παρέλαβε τα καρτελάκια, αλλά δεν έχει πει ακόμη αν τα έστειλε. Κοίτα πρώτα τον εκτυπωτή.', proceed: 'Έλεγχος ξανά',
        };
        case 'notPrinted': return {
            icon: Printer, tone: 'warning', printed: 'maybe', title: 'Δεν βγήκαν τα καρτελάκια;',
            text: 'Τα Windows τα παρέλαβαν, άρα μπορεί να περιμένουν ακόμη στον εκτυπωτή.',
            steps: ['Υπάρχει χαρτί, το καπάκι είναι κλειστό και δεν ανάβει κόκκινο φως.', 'Στο PC, η ουρά του εκτυπωτή δεν είναι σε παύση. Αν περιμένουν εκεί, άσε τα να βγουν ή ακύρωσέ τα πριν στείλεις ξανά.'],
            proceed: 'Εκτύπωση ξανά',
        };
    }
}

const TILE = { question: 'bg-laurel-100 text-laurel-700', warning: 'bg-amber-50 text-amber-700', danger: 'bg-red-50 text-red-700' };

function PrintProblemDialog({ job }: { job: PrintJob }) {
    const kind = job.problem!.kind;
    const [online, setOnline] = useState(false);
    useEffect(() => {
        if (kind !== 'offline') return undefined;
        let active = true;
        const timer = setInterval(() => { void labelPrinter.isOnline(job.model).then(value => { if (active) setOnline(value); }); }, 5000);
        return () => { active = false; clearInterval(timer); };
    }, [kind, job.model]);

    const { icon: Icon, tone, title, text, steps, printed, proceed } = explainPrintProblem(job, online);
    const titleId = useId();
    const textId = useId();
    const dialogRef = useRef<HTMLDivElement>(null);
    const question = kind === 'large' || kind === 'outdated' || kind === 'labels';
    const leave = () => question ? labelPrinter.close(job.id) : labelPrinter.fold(job.id);
    const leaveRef = useRef(leave);
    leaveRef.current = leave;

    useEffect(() => {
        const previous = document.activeElement as HTMLElement | null;
        // The window itself takes the focus: an Enter meant for a scanner field must not send labels again.
        dialogRef.current?.focus();
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                leaveRef.current();
            } else if (event.key === 'Tab') {
                const buttons = [...(dialogRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
                if (!buttons.length) return;
                event.preventDefault();
                const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
                buttons[at < 0 ? (event.shiftKey ? buttons.length - 1 : 0) : (at + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length].focus();
            }
        };
        window.addEventListener('keydown', onKeyDown, true);
        return () => { window.removeEventListener('keydown', onKeyDown, true); previous?.focus?.(); };
    }, []);

    const update = () => { labelPrinter.close(job.id); appUpdates.requestRestart('Η νέα έκδοση έχει την πιο πρόσφατη διάταξη ετικετών.'); };
    return createPortal(
        <div className={`fixed inset-0 z-10000 flex items-center justify-center p-4 print:hidden ${OVERLAY}`}>
            <div ref={dialogRef} tabIndex={-1} role="alertdialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={textId} className={`w-full max-w-lg outline-none ${DIALOG}`}>
                <div className="flex items-start gap-3 px-5 pt-5">
                    <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${TILE[tone]}`}><Icon size={19} aria-hidden /></span>
                    <div className="min-w-0 flex-1">
                        <h2 id={titleId} className="font-display text-lg font-bold leading-snug text-slate-900">{title}</h2>
                        <p className="mt-0.5 break-words text-sm text-slate-500">{job.title} · {labels(job.total)} · <span className="whitespace-nowrap">{printerNames[job.model]}</span></p>
                    </div>
                    <IconButton icon={X} label="Κλείσιμο" onClick={leave} className="-mr-1 -mt-1" />
                </div>
                <div className="min-h-0 space-y-4 overflow-y-auto px-5 py-4">
                    <p id={textId} className="text-sm leading-relaxed text-slate-700">{text}</p>
                    {job.problem!.kind === 'labels' ? (
                        <ul className="max-h-48 divide-y divide-slate-100 overflow-y-auto border-y border-slate-100 text-sm">
                            {job.problem!.labels.map((label, index) => (
                                <li key={index} className="py-2"><span className="font-mono font-semibold text-slate-900">{label.code}</span><span className="block break-words text-xs text-slate-500">{label.reason}</span></li>
                            ))}
                        </ul>
                    ) : null}
                    {steps ? <ul className="list-disc space-y-1.5 pl-5 text-sm leading-snug text-slate-600 marker:text-slate-300">{steps.map(step => <li key={step}>{step}</li>)}</ul> : null}
                    <div className="flex flex-wrap gap-2 empty:hidden">
                        {job.delivered > 0 && kind !== 'notPrinted' ? <StatusPill tone="success" icon={CheckCircle}>{`Στάλθηκαν ${formatNumber(job.delivered)} από ${formatNumber(job.total)}`}</StatusPill> : null}
                        {printed === 'none' ? <StatusPill icon={CheckCircle}>{job.delivered > 0 ? 'Τα υπόλοιπα δεν τυπώθηκαν' : 'Δεν τυπώθηκε τίποτα'}</StatusPill> : null}
                        {printed === 'maybe' ? <StatusPill tone="warning" icon={AlertTriangle}>Ίσως βγήκαν μερικά · έλεγξε πρώτα</StatusPill> : null}
                    </div>
                </div>
                <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3 max-md:flex-col-reverse max-md:items-stretch">
                    <Button variant="quiet" className="md:mr-auto" onClick={() => labelPrinter.close(job.id)}>{kind === 'notPrinted' ? 'Βγήκαν τελικά' : 'Ακύρωση'}</Button>
                    {job.canUseBrowser && kind !== 'large' && kind !== 'outdated' && kind !== 'lost' && kind !== 'stuck' ? <Button onClick={() => labelPrinter.useBrowser(job.id)}>Από τον browser</Button> : null}
                    {kind === 'stuck' ? <Button onClick={() => labelPrinter.sendAgain(job.id)}>Νέα αποστολή</Button> : null}
                    {kind === 'outdated' ? <Button variant="primary" onClick={update}>Ενημέρωση</Button> : null}
                    {proceed ? <Button variant={kind === 'outdated' ? 'secondary' : 'primary'} icon={question ? undefined : online ? Printer : RotateCcw} onClick={() => labelPrinter.proceed(job.id)}>{proceed}</Button> : null}
                </div>
            </div>
        </div>,
        document.body,
    );
}

/** Follows every label print: a quiet notice while it goes well, one window when it needs an answer. */
export default function LabelPrintCenter() {
    const jobs = useSyncExternalStore(labelPrinter.subscribe, labelPrinter.getSnapshot);
    const { notify, dismiss } = useUI();
    const shown = useRef(new Map<string, PrintJob>());

    useEffect(() => {
        for (const id of [...shown.current.keys()]) {
            if (jobs.some(job => job.id === id)) continue;
            shown.current.delete(id);
            dismiss(noticeId(id));
        }
        for (const job of jobs) {
            const before = shown.current.get(job.id);
            if (before && before.phase === job.phase && before.folded === job.folded && before.delivered === job.delivered && before.problem === job.problem) continue;
            shown.current.set(job.id, job);
            const id = noticeId(job.id);
            const about = `${job.title} · ${labels(job.total)}`;
            if (job.phase === 'problem') {
                if (!job.folded) { dismiss(id); continue; }
                notify({
                    id, type: 'warning', persistent: true, message: 'Η εκτύπωση περιμένει απάντηση', detail: about,
                    action: { label: 'Άνοιγμα', onClick: () => labelPrinter.unfold(job.id) }, onClose: () => labelPrinter.close(job.id),
                });
            } else if (job.phase === 'done') {
                notify({
                    id, type: 'success', message: job.total === 1 ? 'Στάλθηκε στον εκτυπωτή' : 'Στάλθηκαν στον εκτυπωτή',
                    detail: `${about} · ${printerNames[job.model]}`,
                    action: { label: job.total === 1 ? 'Δεν βγήκε;' : 'Δεν βγήκαν;', onClick: () => labelPrinter.reportMissing(job.id) }, onClose: () => labelPrinter.close(job.id),
                });
            } else {
                notify({
                    id, type: 'progress',
                    message: { checking: 'Έλεγχος εκτυπωτή…', sending: 'Αποστολή στον εκτυπωτή…', waiting: 'Περιμένουμε το PC του εκτυπωτή…', printing: 'Ο εκτυπωτής παραλαμβάνει…' }[job.phase],
                    detail: job.parts > 1 ? `${about} · μέρος ${job.part + 1} από ${job.parts}` : about,
                    progress: job.parts > 1 ? job.delivered / job.total * 100 : undefined,
                });
            }
        }
    }, [jobs, notify, dismiss]);

    const open = jobs.find(job => job.phase === 'problem' && !job.folded);
    return open ? <PrintProblemDialog key={`${open.id}-${open.problem!.kind}`} job={open} /> : null;
}
