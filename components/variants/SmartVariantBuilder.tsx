import React, { useMemo, useState } from 'react';
import { Check, CheckCheck, ChevronDown, Plus } from 'lucide-react';
import { Gender } from '../../types';
import { useRestartDraft } from '../../hooks/useRestartBlocker';
import { formatNumber } from '../../utils/numberFormat';
import { formatCurrency } from '../../utils/pricingEngine';
import { availableFinishes } from '../ProductRegistry/constants';
import { getStoneChipStyle } from '../../features/products/registryStoneChipStyles';
import { getStoneCatalogForGender, StoneCatalogEntry } from '../../features/products/variantSmartAdd';
import StoneCodeText from '../StoneCodeText';
import SkuColorizedText from '../SkuColorizedText';
import { Button, FilterChip, IconButton, INPUT, SearchField } from '../ui/kit';

export type SmartVariantPlanStatus = 'new' | 'exists' | 'incompatible';

export interface SmartVariantPlanEntry {
    suffix: string;
    finishCode: string;
    stoneCode: string;
    status: SmartVariantPlanStatus;
}

interface Props {
    masterSku: string;
    gender?: Gender | '';
    /** Finishes selected when the builder mounts. */
    initialFinishes?: string[];
    /** Resolves finish × stone combinations ('' stone = plain metal) against the existing variants. */
    plan: (finishCodes: string[], stoneCodes: string[]) => SmartVariantPlanEntry[];
    /** Creates the planned variants; returns how many were added. */
    onCreate: (finishCodes: string[], stoneCodes: string[]) => number;
    /** Adds one variant from a fully typed suffix; returns true when it was added. */
    onManualAdd: (suffix: string, description: string) => boolean;
    /** Optional cost estimate shown on preview chips. */
    estimateCost?: (suffix: string) => number;
    /** Registers the in-progress selection as an unsaved draft (restart blocker). */
    draft?: { label: string; identity?: string };
}

const FINISH_DOT: Record<string, string> = {
    '': 'bg-slate-400',
    P: 'bg-stone-600',
    D: 'bg-orange-500',
    X: 'bg-amber-500',
    H: 'bg-cyan-500',
};

// Stone families derived from catalogue names, so new codes fall into a group automatically.
const STONE_GROUPS: { id: string; label: string; match: (stone: StoneCatalogEntry) => boolean }[] = [
    { id: 'zircon', label: 'Ζιργκόν', match: (s) => s.name.includes('Ζιργκόν') },
    { id: 'copper', label: 'Κόπερ', match: (s) => s.name.includes('Κόπερ') },
    { id: 'agate', label: 'Αχάτες', match: (s) => s.name.includes('Αχάτης') },
    { id: 'triplet', label: 'Τριπλέτες', match: (s) => s.name.includes('Τριπλέτα') },
    { id: 'suleman', label: 'Σουλεμάνηδες', match: (s) => s.name.includes('Σουλεμάνης') },
];

const getStoneGroupId = (stone: StoneCatalogEntry) => STONE_GROUPS.find((g) => g.match(stone))?.id ?? 'natural';

const labelClass = 'text-sm font-semibold text-slate-800';
/** Selected / not selected look of every choice chip here. */
const chipState = (selected: boolean) => (selected
    ? 'border-laurel-500 bg-laurel-50 text-slate-900'
    : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900');

const ALL_FINISH_CODES = availableFinishes.map((f) => f.code);

export default function SmartVariantBuilder({ masterSku, gender, initialFinishes = [], plan, onCreate, onManualAdd, estimateCost, draft }: Props) {
    const resolvedGender = (gender || Gender.Unisex) as Gender;

    const [finishes, setFinishes] = useState<string[]>(initialFinishes);
    const [selectedStones, setSelectedStones] = useState<string[]>([]);
    const [groupId, setGroupId] = useState('all');
    const [search, setSearch] = useState('');
    const [customCode, setCustomCode] = useState('');
    const [showManual, setShowManual] = useState(false);
    const [manualSuffix, setManualSuffix] = useState('');
    const [manualDesc, setManualDesc] = useState('');

    useRestartDraft(draft?.label ?? '', { finishes, selectedStones, customCode, manualSuffix, manualDesc }, { enabled: !!draft, identity: draft?.identity });

    const stoneCatalog = useMemo(() => getStoneCatalogForGender(resolvedGender), [resolvedGender]);
    const stoneNames = useMemo(() => new Map(stoneCatalog.map((s) => [s.code, s.name])), [stoneCatalog]);

    // A stone is offered while at least one of the relevant finishes still lacks it.
    const finishesForAvailability = finishes.length > 0 ? finishes : ALL_FINISH_CODES;
    const availableCatalog = useMemo(
        () => stoneCatalog.filter((s) => selectedStones.includes(s.code) || plan(finishesForAvailability, [s.code]).some((e) => e.status === 'new')),
        [stoneCatalog, plan, finishesForAvailability, selectedStones],
    );

    const groups = useMemo(() => {
        const counts = new Map<string, number>();
        availableCatalog.forEach((s) => counts.set(getStoneGroupId(s), (counts.get(getStoneGroupId(s)) || 0) + 1));
        const list = [{ id: 'all', label: 'Όλες', count: availableCatalog.length }];
        STONE_GROUPS.forEach((g) => { if (counts.get(g.id)) list.push({ id: g.id, label: g.label, count: counts.get(g.id)! }); });
        if (counts.get('natural')) list.push({ id: 'natural', label: 'Ημιπολύτιμοι', count: counts.get('natural')! });
        return list;
    }, [availableCatalog]);

    const activeGroupId = groups.some((g) => g.id === groupId) ? groupId : 'all';

    const visibleStones = useMemo(() => {
        const term = search.trim().toUpperCase();
        return availableCatalog.filter((s) =>
            (activeGroupId === 'all' || getStoneGroupId(s) === activeGroupId) &&
            (!term || s.code.includes(term) || s.name.toUpperCase().includes(term)),
        );
    }, [availableCatalog, activeGroupId, search]);

    const activeGroupLabel = groups.find((g) => g.id === activeGroupId)?.label ?? 'Όλες';
    const allVisibleSelected = visibleStones.length > 0 && visibleStones.every((s) => selectedStones.includes(s.code));

    // Plain metal and stones are mutually exclusive: plain is active exactly when no stone is picked.
    const includePlain = selectedStones.length === 0;
    const stoneTargets = useMemo(() => (selectedStones.length === 0 ? [''] : selectedStones), [selectedStones]);
    const entries = useMemo(
        () => (finishes.length > 0 && stoneTargets.length > 0 ? plan(finishes, stoneTargets) : []),
        [finishes, stoneTargets, plan],
    );
    const newEntries = entries.filter((e) => e.status === 'new');
    const newCount = newEntries.length;
    const totalCost = estimateCost ? newEntries.reduce((sum, e) => sum + estimateCost(e.suffix), 0) : 0;

    // A finish is "complete" when every target combination for it already exists.
    const isFinishComplete = (code: string) =>
        stoneTargets.length > 0 && plan([code], stoneTargets).every((e) => e.status !== 'new');

    const toggleFinish = (code: string) =>
        setFinishes((prev) => (prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]));
    const toggleStone = (code: string) =>
        setSelectedStones((prev) => (prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]));
    const selectAllVisible = () => {
        if (allVisibleSelected) {
            const visible = new Set(visibleStones.map((s) => s.code));
            setSelectedStones((prev) => prev.filter((c) => !visible.has(c)));
        } else {
            setSelectedStones((prev) => [...prev, ...visibleStones.map((s) => s.code).filter((c) => !prev.includes(c))]);
        }
    };
    const addCustomCode = () => {
        const code = customCode.trim().toUpperCase();
        if (!code) return;
        if (!selectedStones.includes(code)) setSelectedStones((prev) => [...prev, code]);
        setCustomCode('');
    };

    const handleCreate = () => {
        const added = onCreate(finishes, stoneTargets);
        if (added > 0) setSelectedStones([]);
    };

    const handleManualAdd = (e: React.FormEvent) => {
        e.preventDefault();
        if (onManualAdd(manualSuffix.trim().toUpperCase(), manualDesc.trim())) {
            setManualSuffix('');
            setManualDesc('');
        }
    };

    return (
        <div className="space-y-6">
            {/* Finishes */}
            <div>
                <div className="mb-2 flex items-center justify-between">
                    <span className={labelClass}>Φινίρισμα</span>
                    <button type="button" onClick={() => setFinishes(ALL_FINISH_CODES)} className="rounded-md px-1.5 text-xs font-semibold text-laurel-700 transition-colors hover:bg-laurel-50">
                        Όλα
                    </button>
                </div>
                <div className="flex flex-wrap gap-2">
                    {availableFinishes.map((finish) => {
                        const isSelected = finishes.includes(finish.code);
                        const isComplete = isFinishComplete(finish.code);
                        return (
                            <button
                                key={finish.code || 'lustre'}
                                type="button"
                                aria-pressed={isSelected}
                                onClick={() => toggleFinish(finish.code)}
                                title={isComplete ? 'Όλοι οι επιλεγμένοι συνδυασμοί υπάρχουν ήδη' : undefined}
                                className={`inline-flex h-10 select-none items-center gap-2 rounded-xl border px-3.5 text-sm font-semibold transition-colors ${chipState(isSelected)} ${isComplete ? 'opacity-50' : ''}`}
                            >
                                <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${FINISH_DOT[finish.code]}`} aria-hidden />
                                {finish.label}
                                {finish.code && <span className="font-mono text-xs text-slate-500">{finish.code}</span>}
                                {isSelected && <Check size={14} strokeWidth={3} className="text-laurel-700" aria-hidden />}
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Stones */}
            <div>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <span className={labelClass}>
                        Πέτρες{' '}
                        <span className="font-normal text-slate-500">
                            ({resolvedGender === Gender.Men ? 'Ανδρικές' : resolvedGender === Gender.Women ? 'Γυναικείες' : 'Όλες'})
                        </span>
                    </span>
                    {selectedStones.length > 0 && (
                        <button type="button" onClick={() => setSelectedStones([])} className="rounded-md px-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900">
                            Καθαρισμός ({formatNumber(selectedStones.length)})
                        </button>
                    )}
                </div>

                <div className="mb-3 flex flex-wrap gap-1.5">
                    {groups.map((g) => (
                        <FilterChip key={g.id} active={activeGroupId === g.id} count={g.count} onClick={() => setGroupId(g.id)}>{g.label}</FilterChip>
                    ))}
                </div>

                <div className="mb-3 flex flex-col gap-2 sm:flex-row">
                    <SearchField label="Αναζήτηση πέτρας ή κωδικού" placeholder="Αναζήτηση πέτρας ή κωδικού…" value={search} onChange={setSearch} className="flex-1" />
                    <Button
                        icon={CheckCheck}
                        onClick={selectAllVisible}
                        disabled={visibleStones.length === 0}
                        title={`Επιλογή όλων των πετρών: ${activeGroupLabel}`}
                    >
                        {allVisibleSelected ? 'Αποεπιλογή' : 'Όλες'} {activeGroupId === 'all' ? 'οι πέτρες' : `· ${activeGroupLabel}`}
                        <span className="font-medium tabular-nums text-slate-500">{formatNumber(visibleStones.length)}</span>
                    </Button>
                </div>

                <div className="custom-scrollbar flex max-h-60 flex-wrap gap-1.5 overflow-y-auto">
                    <button
                        type="button"
                        aria-pressed={includePlain}
                        onClick={() => setSelectedStones([])}
                        className={`inline-flex h-9 select-none items-center gap-1.5 rounded-lg border px-2.5 text-sm font-medium transition-colors ${chipState(includePlain)}`}
                    >
                        <span className="h-2.5 w-2.5 shrink-0 rounded-full border border-slate-400" aria-hidden />
                        Σκέτο μέταλλο
                        {includePlain && <Check size={14} strokeWidth={3} className="text-laurel-700" aria-hidden />}
                    </button>
                    {visibleStones.map((stone) => {
                        const style = getStoneChipStyle(stone.code);
                        const isActive = selectedStones.includes(stone.code);
                        return (
                            <button
                                key={stone.code}
                                type="button"
                                aria-pressed={isActive}
                                aria-label={`Πέτρα ${stone.name}`}
                                onClick={() => toggleStone(stone.code)}
                                className={`inline-flex h-9 select-none items-center gap-1.5 rounded-lg border px-2.5 text-sm font-medium transition-colors ${chipState(isActive)}`}
                            >
                                <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${style.dot}`} aria-hidden />
                                {stone.name}
                                <span className="font-mono text-xs"><StoneCodeText code={stone.code} /></span>
                                {isActive && <Check size={14} strokeWidth={3} className="shrink-0 text-laurel-700" aria-hidden />}
                            </button>
                        );
                    })}
                    {selectedStones.filter((code) => !stoneNames.has(code)).map((code) => (
                        <button
                            key={code}
                            type="button"
                            aria-pressed
                            onClick={() => toggleStone(code)}
                            className="inline-flex h-9 select-none items-center gap-1.5 rounded-lg border border-laurel-500 bg-laurel-50 px-2.5 font-mono text-sm font-semibold text-slate-900"
                        >
                            {code} <Check size={14} strokeWidth={3} className="text-laurel-700" aria-hidden />
                        </button>
                    ))}
                    {visibleStones.length === 0 && <p className="px-2 py-1.5 text-sm text-slate-500">Δεν υπάρχουν άλλες πέτρες για νέους συνδυασμούς.</p>}
                </div>

                <div className="mt-3 flex max-w-sm items-center gap-2">
                    <input
                        type="text"
                        value={customCode}
                        onChange={(e) => setCustomCode(e.target.value.toUpperCase())}
                        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addCustomCode(); } }}
                        placeholder="Άλλος κωδικός πέτρας + Enter"
                        aria-label="Άλλος κωδικός πέτρας"
                        className={`${INPUT} h-10`}
                    />
                    <IconButton icon={Plus} label="Προσθήκη κωδικού πέτρας" bordered onClick={addCustomCode} disabled={!customCode.trim()} />
                </div>
            </div>

            {/* Preview */}
            <div className="border-t border-slate-200 pt-4">
                <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3">
                    <span className={labelClass}>Προεπισκόπηση</span>
                    <span className="text-sm tabular-nums text-slate-600">
                        {formatNumber(newCount)} νέες{entries.length - newCount > 0 ? ` · ${formatNumber(entries.length - newCount)} παραλείπονται` : ''}
                        {estimateCost && newCount > 0 ? ` · ${formatCurrency(totalCost / newCount)} μ.ό. κόστος` : ''}
                    </span>
                </div>
                {entries.length > 0 ? (
                    <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto custom-scrollbar">
                        {entries.map((entry) => (
                            <span
                                key={`${entry.finishCode}-${entry.stoneCode}`}
                                title={entry.status === 'exists'
                                    ? 'Υπάρχει ήδη'
                                    : entry.status === 'incompatible'
                                        ? 'Μη συμβατό με το φινίρισμα του Master'
                                        : [stoneNames.get(entry.stoneCode), estimateCost ? formatCurrency(estimateCost(entry.suffix)) : null].filter(Boolean).join(' · ')}
                                className={`inline-flex items-center rounded-lg border bg-white px-2 py-1 text-xs ${entry.status === 'new' ? 'border-slate-200' : 'border-dashed border-slate-300 line-through opacity-50'}`}
                            >
                                <SkuColorizedText sku={masterSku} suffix={entry.suffix} gender={resolvedGender} mono />
                            </span>
                        ))}
                    </div>
                ) : (
                    <p className="text-sm text-slate-500">Επιλέξτε τουλάχιστον ένα φινίρισμα.</p>
                )}
                <Button variant="primary" icon={Plus} onClick={handleCreate} disabled={newCount === 0} className="mt-4">
                    {newCount > 0 ? `Δημιουργία ${formatNumber(newCount)} ${newCount === 1 ? 'παραλλαγής' : 'παραλλαγών'}` : 'Δημιουργία'}
                </Button>
            </div>

            {/* Manual suffix */}
            <div className="border-t border-slate-100 pt-4">
                <button type="button" onClick={() => setShowManual((v) => !v)} className="flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-slate-900">
                    Χειροκίνητη προσθήκη πλήρους suffix
                    <ChevronDown size={14} className={`transition-transform ${showManual ? 'rotate-180' : ''}`} />
                </button>
                {showManual && (
                    <form onSubmit={handleManualAdd} className="mt-3 grid grid-cols-1 gap-2 animate-in fade-in slide-in-from-top-1 sm:grid-cols-[8rem_minmax(0,1fr)_auto]">
                        <input
                            type="text"
                            value={manualSuffix}
                            onChange={(e) => setManualSuffix(e.target.value.toUpperCase())}
                            placeholder="π.χ. XBSU"
                            aria-label="Πλήρες suffix"
                            className={`${INPUT} h-10 font-mono`}
                        />
                        <input
                            type="text"
                            value={manualDesc}
                            onChange={(e) => setManualDesc(e.target.value)}
                            placeholder="Περιγραφή (αυτόματη αν μείνει κενή)"
                            aria-label="Περιγραφή παραλλαγής"
                            className={`${INPUT} h-10`}
                        />
                        <Button type="submit" icon={Plus}>Προσθήκη</Button>
                    </form>
                )}
            </div>
        </div>
    );
}
