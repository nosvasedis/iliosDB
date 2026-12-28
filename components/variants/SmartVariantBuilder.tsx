import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, CheckCheck, ChevronDown, Lightbulb, Plus } from 'lucide-react';
import { Gender } from '../../types';
import { useRestartDraft } from '../../hooks/useRestartBlocker';
import { formatNumber } from '../../utils/numberFormat';
import { formatCurrency } from '../../utils/pricingEngine';
import { availableFinishes } from '../ProductRegistry/constants';
import { getStoneChipStyle } from '../../features/products/registryStoneChipStyles';
import { getStoneCatalogForGender, isStoneOfOtherGender, type StoneCatalogEntry } from '../../features/products/variantSmartAdd';
import { getStoneGroupId, isStoneWithExtra, STONE_GROUP_ORDER, STONE_GROUPS } from '../../features/products/stoneGroups';
import { buildMulticolorLabel, MULTICOLOR_CODE, multicolorName, settledMulticolorKind, type MulticolorKind, type RecipeStoneProfile } from '../../features/products/multicolorStones';
import { normalizeStoneName } from '../../features/resources/stoneFamilies';
import StoneCodeText from '../StoneCodeText';
import SkuColorizedText from '../SkuColorizedText';
import { Button, FilterChip, IconButton, INPUT, SearchField, SegmentedControl, Tip } from '../ui/kit';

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
    onCreate: (finishCodes: string[], stoneCodes: string[], multicolorLabel?: string) => number;
    /** Adds one variant from a fully typed suffix; returns true when it was added. */
    onManualAdd: (suffix: string, description: string) => boolean;
    /** Optional cost estimate shown on preview chips. */
    estimateCost?: (suffix: string) => number;
    /** What the chosen materials say about the stones: Διπλέτες or Ζιργκόν, for men or for women. */
    recipeStones?: RecipeStoneProfile;
    /** Lets a wrong gender be corrected on the spot, from the hint about the materials. */
    onGenderChange?: (gender: Gender) => void;
    /** Also shows the gender itself as a choice above the stones. */
    showGenderChoice?: boolean;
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

/** One stone on offer. MUL appears once per kind (Διπλέτες, Ζιργκόν), so the key can differ from the code. */
interface StoneOption extends StoneCatalogEntry {
    key: string;
    kind?: MulticolorKind;
}

const FIT_GROUP = 'fit';
const NO_STONES: RecipeStoneProfile = { kinds: [], audience: null };
const isZirconStone = (stone: StoneOption) => (stone.kind ? stone.kind === 'zircon' : stone.name.includes('Ζιργκόν'));
const codeOf = (key: string) => key.split(':')[0];

const GENDER_STONES: Record<string, string> = { [Gender.Men]: 'ανδρικές', [Gender.Women]: 'γυναικείες', [Gender.Unisex]: 'ανδρικές και γυναικείες' };
const GENDER_CHOICES = [
    { value: Gender.Women, label: 'Γυναικείο' },
    { value: Gender.Men, label: 'Ανδρικό' },
    { value: Gender.Unisex, label: 'Unisex' },
];

const labelClass = 'text-sm font-semibold text-slate-800';
/** Selected / not selected look of every choice chip here. */
const chipState = (selected: boolean) => (selected
    ? 'border-laurel-500 bg-laurel-50 text-slate-900'
    : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900');

const ALL_FINISH_CODES = availableFinishes.map((f) => f.code);

export default function SmartVariantBuilder({ masterSku, gender, initialFinishes = [], plan, onCreate, onManualAdd, estimateCost, recipeStones = NO_STONES, onGenderChange, showGenderChoice = false, draft }: Props) {
    const resolvedGender = (gender || Gender.Unisex) as Gender;

    const [finishes, setFinishes] = useState<string[]>(initialFinishes);
    const [selectedStones, setSelectedStones] = useState<string[]>([]);
    const [groupId, setGroupId] = useState<string | null>(null);
    const [search, setSearch] = useState('');
    const [mixStones, setMixStones] = useState<string[]>([]);
    const [customCode, setCustomCode] = useState('');
    const [showManual, setShowManual] = useState(false);
    const [manualSuffix, setManualSuffix] = useState('');
    const [manualDesc, setManualDesc] = useState('');

    useRestartDraft(draft?.label ?? '', { finishes, selectedStones, mixStones, customCode, manualSuffix, manualDesc }, { enabled: !!draft, identity: draft?.identity });

    // One MUL chip once the materials settle what it is; both while they do not.
    const settledKind = settledMulticolorKind(recipeStones);
    const stoneCatalog = useMemo<StoneOption[]>(() => getStoneCatalogForGender(resolvedGender).flatMap((stone): StoneOption[] => {
        if (stone.code !== MULTICOLOR_CODE) return [{ ...stone, key: stone.code }];
        const kinds: MulticolorKind[] = settledKind ? [settledKind] : ['doublet', 'zircon'];
        return kinds.map((kind) => ({ code: stone.code, name: multicolorName(kind), key: `${stone.code}:${kind}`, kind }));
    }), [resolvedGender, settledKind]);
    const stoneByKey = useMemo(() => new Map(stoneCatalog.map((s) => [s.key, s])), [stoneCatalog]);
    const selectedCodes = useMemo(() => [...new Set(selectedStones.map(codeOf))], [selectedStones]);

    // A stone picked for the other gender (or the other kind of MUL) must not survive the change.
    useEffect(() => {
        setSelectedStones((prev) => {
            const next = prev.filter((key) => stoneByKey.has(key) || (!key.includes(':') && !isStoneOfOtherGender(key, resolvedGender)));
            return next.length === prev.length ? prev : next;
        });
    }, [stoneByKey, resolvedGender]);

    // A stone is offered while at least one of the relevant finishes still lacks it.
    const finishesForAvailability = finishes.length > 0 ? finishes : ALL_FINISH_CODES;
    const availableCatalog = useMemo(
        () => {
            const offered = stoneCatalog.filter((s) => selectedStones.includes(s.key) || plan(finishesForAvailability, [s.code]).some((e) => e.status === 'new'));
            // Plain stones first; multicolour and «stone + extra» after them.
            const special = (s: StoneOption) => (isStoneWithExtra(s.name) ? 2 : s.kind ? 1 : 0);
            return offered.sort((a, b) => special(a) - special(b));
        },
        [stoneCatalog, plan, finishesForAvailability, selectedStones],
    );

    /** Same kind of stone as the one in the recipe. */
    const fitsRecipe = useCallback((s: StoneOption) => settledKind === null || isZirconStone(s) === (settledKind === 'zircon'), [settledKind]);

    const groups = useMemo(() => {
        const counts = new Map<string, number>();
        availableCatalog.forEach((s) => counts.set(getStoneGroupId(s), (counts.get(getStoneGroupId(s)) || 0) + 1));
        const list = [{ id: 'all', label: 'Όλες', count: availableCatalog.length }];
        const fitting = settledKind ? availableCatalog.filter(fitsRecipe).length : 0;
        if (fitting > 0) list.unshift({ id: FIT_GROUP, label: 'Ταιριάζουν στα υλικά', count: fitting });
        STONE_GROUP_ORDER.forEach((id) => {
            const group = STONE_GROUPS.find((g) => g.id === id);
            if (group && counts.get(id)) list.push({ id, label: group.label, count: counts.get(id)! });
        });
        return list;
    }, [availableCatalog, settledKind, fitsRecipe]);

    const activeGroupId = groupId && groups.some((g) => g.id === groupId) ? groupId : groups[0].id;

    const visibleStones = useMemo(() => {
        const term = search.trim();
        const plainTerm = normalizeStoneName(term);
        return availableCatalog.filter((s) => {
            // A search looks through every stone, whatever group is open.
            if (term) return s.code.includes(term.toUpperCase()) || normalizeStoneName(s.name).includes(plainTerm);
            if (activeGroupId === FIT_GROUP) return fitsRecipe(s);
            return activeGroupId === 'all' || getStoneGroupId(s) === activeGroupId;
        });
    }, [availableCatalog, activeGroupId, search, fitsRecipe]);

    const activeGroupLabel = groups.find((g) => g.id === activeGroupId)?.label ?? 'Όλες';
    // The two kinds of MUL share one code, so «select all» takes only the first of them.
    const selectableStones = visibleStones.filter((s, index) => visibleStones.findIndex((other) => other.code === s.code) === index);
    const allVisibleSelected = selectableStones.length > 0 && selectableStones.every((s) => selectedCodes.includes(s.code));

    // What a multicolour piece is made of. Optional, and kept in the variant's description.
    const chosenMix = selectedStones.map((key) => stoneByKey.get(key)).find((s) => s?.kind);
    const mixOptions = useMemo(
        () => (chosenMix ? stoneCatalog.filter((s) => !s.kind && !isStoneWithExtra(s.name) && isZirconStone(s) === (chosenMix.kind === 'zircon')) : []),
        [chosenMix, stoneCatalog],
    );
    const multicolorLabel = chosenMix?.kind
        ? buildMulticolorLabel(chosenMix.kind, mixOptions.filter((s) => mixStones.includes(s.code)).map((s) => s.name))
        : undefined;

    // Plain metal and stones are mutually exclusive: plain is active exactly when no stone is picked.
    const includePlain = selectedStones.length === 0;
    const stoneTargets = useMemo(() => (selectedCodes.length === 0 ? [''] : selectedCodes), [selectedCodes]);
    const entries = useMemo(
        () => (finishes.length > 0 && stoneTargets.length > 0 ? plan(finishes, stoneTargets) : []),
        [finishes, stoneTargets, plan],
    );
    const newEntries = entries.filter((e) => e.status === 'new');
    const newCount = newEntries.length;
    const totalCost = estimateCost ? newEntries.reduce((sum, e) => sum + estimateCost(e.suffix), 0) : 0;

    const audienceMismatch = recipeStones.audience && recipeStones.audience !== resolvedGender ? recipeStones.audience : null;

    // A finish is "complete" when every target combination for it already exists.
    const isFinishComplete = (code: string) =>
        stoneTargets.length > 0 && plan([code], stoneTargets).every((e) => e.status !== 'new');

    const toggleFinish = (code: string) =>
        setFinishes((prev) => (prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]));
    const toggleStone = (key: string) =>
        setSelectedStones((prev) => (prev.includes(key) ? prev.filter((c) => c !== key) : [...prev.filter((c) => codeOf(c) !== codeOf(key)), key]));
    const toggleMixStone = (code: string) =>
        setMixStones((prev) => (prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]));
    const selectAllVisible = () => {
        if (allVisibleSelected) {
            const visible = new Set(selectableStones.map((s) => s.code));
            setSelectedStones((prev) => prev.filter((key) => !visible.has(codeOf(key))));
        } else {
            setSelectedStones((prev) => {
                const codes = new Set(prev.map(codeOf));
                return [...prev, ...selectableStones.filter((s) => !codes.has(s.code)).map((s) => s.key)];
            });
        }
    };
    const addCustomCode = () => {
        const code = customCode.trim().toUpperCase();
        if (!code) return;
        const known = stoneCatalog.find((s) => s.code === code);
        if (!selectedCodes.includes(code)) setSelectedStones((prev) => [...prev, known?.key ?? code]);
        setCustomCode('');
    };

    const handleCreate = () => {
        const added = onCreate(finishes, stoneTargets, multicolorLabel);
        if (added > 0) {
            setSelectedStones([]);
            setMixStones([]);
        }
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
                        <span className="font-normal text-slate-500">· {GENDER_STONES[resolvedGender]}</span>
                    </span>
                    {selectedStones.length > 0 && (
                        <button type="button" onClick={() => setSelectedStones([])} className="rounded-md px-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900">
                            Καθαρισμός ({formatNumber(selectedStones.length)})
                        </button>
                    )}
                </div>

                {showGenderChoice && onGenderChange && (
                    <SegmentedControl<Gender> label="Για ποιον είναι το κόσμημα" value={resolvedGender} options={GENDER_CHOICES} onChange={onGenderChange} className="mb-3" />
                )}
                {audienceMismatch && (
                    <Tip
                        icon={Lightbulb}
                        className="mb-3"
                        action={onGenderChange && (
                            <Button size="sm" onClick={() => onGenderChange(audienceMismatch)}>
                                Κάντε το {audienceMismatch === Gender.Women ? 'γυναικείο' : 'ανδρικό'}
                            </Button>
                        )}
                    >
                        Τα υλικά που διαλέξατε είναι {audienceMismatch === Gender.Women ? 'γυναικεία' : 'ανδρικά'}, αλλά το κόσμημα είναι {GENDER_CHOICES.find((g) => g.value === resolvedGender)?.label.toLowerCase()}.
                    </Tip>
                )}

                <div className="mb-3 flex flex-wrap gap-1.5">
                    {groups.map((g) => (
                        <FilterChip key={g.id} active={!search.trim() && activeGroupId === g.id} count={g.count} onClick={() => { setGroupId(g.id); setSearch(''); }}>{g.label}</FilterChip>
                    ))}
                </div>

                <div className="mb-3 flex flex-col gap-2 sm:flex-row">
                    <SearchField label="Αναζήτηση πέτρας ή κωδικού" placeholder="Αναζήτηση πέτρας ή κωδικού…" value={search} onChange={setSearch} className="flex-1" />
                    <Button
                        icon={CheckCheck}
                        onClick={selectAllVisible}
                        disabled={selectableStones.length === 0}
                        title={`Επιλογή όλων των πετρών: ${search.trim() ? 'αποτελέσματα αναζήτησης' : activeGroupLabel}`}
                    >
                        {allVisibleSelected ? 'Καμία' : 'Όλες'}
                        <span className="font-medium tabular-nums text-slate-500">{formatNumber(selectableStones.length)}</span>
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
                        const isActive = selectedStones.includes(stone.key);
                        return (
                            <button
                                key={stone.key}
                                type="button"
                                aria-pressed={isActive}
                                aria-label={`Πέτρα ${stone.name}`}
                                onClick={() => toggleStone(stone.key)}
                                className={`inline-flex h-9 select-none items-center gap-1.5 rounded-lg border px-2.5 text-sm font-medium transition-colors ${chipState(isActive)}`}
                            >
                                <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${style.dot}`} aria-hidden />
                                {stone.name}
                                <span className="font-mono text-xs"><StoneCodeText code={stone.code} /></span>
                                {isActive && <Check size={14} strokeWidth={3} className="shrink-0 text-laurel-700" aria-hidden />}
                            </button>
                        );
                    })}
                    {selectedStones.filter((key) => !stoneByKey.has(key)).map((code) => (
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
                    {visibleStones.length === 0 && <p className="px-2 py-1.5 text-sm text-slate-500">{search.trim() ? 'Δεν βρήκαμε τέτοια πέτρα.' : 'Τις έχετε προσθέσει όλες.'}</p>}
                </div>

                {chosenMix && (
                    <div className="mt-3 rounded-2xl bg-slate-50 p-4">
                        <p className="text-sm font-semibold text-slate-800">
                            {chosenMix.kind === 'zircon' ? 'Ποια χρώματα ζιργκόν έχει;' : 'Ποιες διπλέτες έχει;'}{' '}
                            <span className="font-normal text-slate-500">Προαιρετικό, γράφεται στην περιγραφή</span>
                        </p>
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                            {mixOptions.map((stone) => (
                                <FilterChip key={stone.code} active={mixStones.includes(stone.code)} onClick={() => toggleMixStone(stone.code)}>
                                    <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${getStoneChipStyle(stone.code).dot}`} aria-hidden />
                                    {stone.name.replace(/ Ζιργκόν$/, '')}
                                </FilterChip>
                            ))}
                        </div>
                    </div>
                )}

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
                        {newCount === 1 ? '1 νέα' : `${formatNumber(newCount)} νέες`}{entries.length - newCount > 0 ? ` · ${formatNumber(entries.length - newCount)} παραλείπονται` : ''}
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
                                        ? 'Δεν ταιριάζει με το φινίρισμα του κωδικού'
                                        : [entry.stoneCode === MULTICOLOR_CODE && multicolorLabel ? multicolorLabel : stoneByKey.get(entry.stoneCode)?.name, estimateCost ? formatCurrency(estimateCost(entry.suffix)) : null].filter(Boolean).join(' · ')}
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
                    Γράψτε εσείς όλη την κατάληξη
                    <ChevronDown size={14} className={`transition-transform ${showManual ? 'rotate-180' : ''}`} />
                </button>
                {showManual && (
                    <form onSubmit={handleManualAdd} className="mt-3 grid grid-cols-1 gap-2 animate-in fade-in slide-in-from-top-1 sm:grid-cols-[8rem_minmax(0,1fr)_auto]">
                        <input
                            type="text"
                            value={manualSuffix}
                            onChange={(e) => setManualSuffix(e.target.value.toUpperCase())}
                            placeholder="π.χ. XBSU"
                            aria-label="Πλήρης κατάληξη"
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
