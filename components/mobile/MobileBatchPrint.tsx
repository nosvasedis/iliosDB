import { resolveSkuSizeInput, splitSkuSizeInput } from '../../utils/skuSizeInput';
import { getSkuStoneLetterStyle } from '../../utils/skuColoring';
import StoneCodeText from '../StoneCodeText';
import { formatCount, formatNumber } from '../../utils/numberFormat';
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { ArrowLeft, BookImage, Camera, Check, ChevronRight, ImageIcon, Plus, Printer, SearchX, SlidersHorizontal, Tag, X } from 'lucide-react';
import { useUI } from '../UIProvider';
import MobileScreenHeader from './MobileScreenHeader';
import MobileSheet from './MobileSheet';
import { Button, FilterChip, PageTabs, SearchField } from '../ui/kit';
import EmptyState from '../ui/EmptyState';
import IliosLoader from '../ui/IliosLoader';
import { QtyStepper } from '../inventory/ui/StockControls';
import LabelPrintSettingsPanel from '../printing/LabelPrintSettingsPanel';
import BarcodeScanner from '../BarcodeScanner';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/supabase';
import { findProductByScannedCode, getVariantComponents, expandSkuRange, splitSkuComponents } from '../../utils/pricingEngine';
import BarcodeView from '../BarcodeView';
import { Product, ProductVariant } from '../../types';

interface Props {
    onPrintLabels?: (items: { product: Product; variant?: ProductVariant; quantity: number, size?: string, format?: 'standard' | 'simple' | 'retail' }[]) => void;
    onPrintPhotoCatalog?: (products: Product[]) => void;
}

interface QueueItem {
    skuString: string;
    product: Product;
    variant?: ProductVariant;
    qty: number;
    size?: string;
}

// Visual Helpers for Variants
const FINISH_COLORS: Record<string, string> = {
    'X': 'text-amber-500', 
    'P': 'text-slate-500',  
    'D': 'text-orange-500', 
    'H': 'text-cyan-400',   
    '': 'text-slate-400'    
};

const STONE_TEXT_COLORS: Record<string, string> = {
    'CI': 'text-yellow-600', 'MUL': 'text-fuchsia-600',
    'KR': 'text-rose-600', 'QN': 'text-slate-900', 'LA': 'text-blue-600', 'TY': 'text-teal-500',
    'TG': 'text-orange-700', 'IA': 'text-red-800', 'BSU': 'text-slate-800', 'GSU': 'text-emerald-800',
    'RSU': 'text-rose-800', 'MA': 'text-emerald-600', 'FI': 'text-slate-400', 'OP': 'text-indigo-500',
    'NF': 'text-green-800', 'CO': 'text-orange-500', 'PCO': 'text-emerald-500', 'MCO': 'text-purple-500',
    'PAX': 'text-green-600', 'MAX': 'text-blue-700', 'KAX': 'text-red-700', 'AI': 'text-slate-600',
    'AP': 'text-cyan-600', 'AM': 'text-teal-700', 'AZM': 'text-teal-600', 'LR': 'text-indigo-700', 'SB': 'text-sky-500',
    'MP': 'text-blue-500', 'LE': 'text-slate-400', 'PR': 'text-green-500', 'KO': 'text-red-500',
    'MV': 'text-purple-400', 'RZ': 'text-pink-500', 'AK': 'text-cyan-400', 'XAL': 'text-stone-500'
};

export default function MobileBatchPrint({ onPrintPhotoCatalog }: Props) {
    const { data: products } = useQuery({ queryKey: ['products'], queryFn: api.getProducts });
    const { data: settings } = useQuery({ queryKey: ['settings'], queryFn: api.getSettings });
    
    const { showToast } = useUI();
    
    const [queue, setQueue] = useState<QueueItem[]>([]);
    const [showScanner, setShowScanner] = useState(false);
    const [showLabelSettings, setShowLabelSettings] = useState(false);
    const [viewMode, setViewMode] = useState<'list' | 'preview'>('list');
    const [printFormat, setPrintFormat] = useState<'standard' | 'retail'>(() => {
        return (localStorage.getItem('batch_print_format') as 'standard' | 'retail') || 'standard';
    });
    const [showPrice, setShowPrice] = useState(() => {
        const saved = localStorage.getItem('batch_print_show_price');
        if (saved !== null) return saved === 'true';
        const format = (localStorage.getItem('batch_print_format') as 'standard' | 'retail') || 'standard';
        return format === 'standard';
    });
    const [priceTier, setPriceTier] = useState<'wholesale' | 'retail'>(() => {
        return (localStorage.getItem('batch_print_price_tier') as 'wholesale' | 'retail') || 'wholesale';
    });
    const [codifiedPrice, setCodifiedPrice] = useState(() => localStorage.getItem('batch_print_codified_price') === 'true');
    const [activeTab, setActiveTab] = useState<'labels' | 'catalog'>('labels');
    const [catalogSearch, setCatalogSearch] = useState('');
    const [catalogOnlyWithImage, setCatalogOnlyWithImage] = useState(false);
    const [selectedSkus, setSelectedSkus] = useState<Set<string>>(new Set());

    // Smart Entry State
    const [input, setInput] = useState('');
    const [suggestions, setSuggestions] = useState<Product[]>([]);
    const [activeMaster, setActiveMaster] = useState<Product | null>(null);
    const [qty, setQty] = useState(1);
    const inputRef = useRef<HTMLInputElement>(null);

    useEffect(() => { localStorage.setItem('batch_print_format', printFormat); }, [printFormat]);
    useEffect(() => { localStorage.setItem('batch_print_show_price', String(showPrice)); }, [showPrice]);
    useEffect(() => { localStorage.setItem('batch_print_price_tier', priceTier); }, [priceTier]);
    useEffect(() => { localStorage.setItem('batch_print_codified_price', String(codifiedPrice)); }, [codifiedPrice]);

    const catalogProducts = useMemo(() => {
        return (products || [])
            .filter((product) => {
                if (product.is_component) return false;
                if (catalogOnlyWithImage && !product.image_url) return false;
                if (!catalogSearch.trim()) return true;
                const term = catalogSearch.trim().toUpperCase();
                return product.sku.toUpperCase().includes(term) || (product.description || '').toUpperCase().includes(term);
            })
            .sort((a, b) => a.sku.localeCompare(b.sku));
    }, [products, catalogOnlyWithImage, catalogSearch]);

    // --- SMART SEARCH LOGIC ---
    useEffect(() => {
        if (!products) return;
        const term = input.trim().toUpperCase();
        if (term.length < 2) {
            setSuggestions([]);
            return;
        }

        if (term.includes('-')) {
            setSuggestions([]);
            return;
        }

        const numericMatch = term.match(/\d+/);
        const numberTerm = numericMatch ? numericMatch[0] : null;

        const results = products.filter(p => {
            if (p.is_component) return false;
            // 1. Starts With SKU
            if (p.sku.startsWith(term)) return true;
            // 2. Contains Numeric Part
            if (numberTerm && numberTerm.length >= 3 && p.sku.includes(numberTerm)) return true;
            return false;
        }).sort((a, b) => {
            if (a.sku.length !== b.sku.length) return a.sku.length - b.sku.length;
            return a.sku.localeCompare(b.sku);
        }).slice(0, 10);

        setSuggestions(results);
    }, [input, products]);

    const handleSelectMaster = (p: Product) => {
        setActiveMaster(p);
        setInput('');
        setSuggestions([]);
        setQty(1);
    };

    const handleAddItem = (variant: ProductVariant | null) => {
        if (!activeMaster) return;
        const skuString = activeMaster.sku + (variant?.suffix || '');
        
        setQueue(prev => {
            const existingIdx = prev.findIndex(i => i.skuString === skuString);
            if (existingIdx >= 0) {
                const updated = [...prev];
                updated[existingIdx].qty += qty;
                return updated;
            }
            return [{
                skuString,
                product: activeMaster,
                variant: variant || undefined,
                qty
            }, ...prev];
        });

        showToast(`Προστέθηκε: ${skuString} (x${formatNumber(qty)})`, 'success');
        
        setActiveMaster(null);
        setQty(1);
        if (inputRef.current) inputRef.current.focus();
    };

    const executeSmartAdd = () => {
        const term = input.trim().toUpperCase();
        if (!activeMaster && !term) return;
        
        if (activeMaster) {
            handleAddItem(null);
            return;
        }

        const expandedSkus = expandSkuRange(term);
        let addedCount = 0;
        let notFoundCount = 0;

        const newItems: QueueItem[] = [];

        expandedSkus.forEach(rawSku => {
            let matchFound = false;
            const sized = resolveSkuSizeInput(rawSku, products || []);
            const match = sized.invalidSize ? null : sized.match;
            const sizeSuffix = sized.size ? `-${sized.size}` : '';
            
            if (match) {
                // CASE A: Exact Match for a variant or a simple product with no variants
                if (match.variant || (!match.product.variants || match.product.variants.length === 0)) {
                    newItems.push({
                        skuString: match.product.sku + (match.variant?.suffix || '') + sizeSuffix,
                        size: sized.size,
                        product: match.product,
                        variant: match.variant,
                        qty: qty
                    });
                    matchFound = true;
                } 
                // CASE B: Master SKU entered exactly (no variant suffix matched) -> Expansion logic
                else {
                    const variants = match.product.variants || [];
                    const baseVariant = variants.find(v => v.suffix === "");

                    if (baseVariant) {
                        // If the product has a "Master/Lustre" variant (empty suffix),
                        // assume typing the SKU alone refers specifically to that variant.
                        newItems.push({
                            skuString: match.product.sku + sizeSuffix,
                            size: sized.size,
                            product: match.product,
                            variant: baseVariant,
                            qty: qty
                        });
                        matchFound = true;
                    } 
                    else if (variants.length > 0) {
                        // Otherwise, intelligently add ALL available variants
                        variants.forEach(v => {
                            newItems.push({
                                skuString: match.product.sku + v.suffix + sizeSuffix,
                                size: sized.size,
                                product: match.product,
                                variant: v,
                                qty: qty
                            });
                        });
                        matchFound = true;
                    }
                }
            }

            if (matchFound) {
                addedCount++;
            } else {
                notFoundCount++;
            }
        });

        if (addedCount > 0) {
            setQueue(prev => {
                const updated = [...prev];
                newItems.forEach(item => {
                    const existingIdx = updated.findIndex(i => i.skuString === item.skuString);
                    if (existingIdx >= 0) {
                        updated[existingIdx].qty += item.qty;
                    } else {
                        updated.unshift(item);
                    }
                });
                return updated;
            });
            showToast(`Προστέθηκαν ${formatNumber(addedCount)} κωδικοί.`, 'success');
            setInput('');
            setQty(1);
        } else {
            showToast("Δεν βρέθηκαν έγκυροι κωδικοί.", "error");
        }
    };

    const handleScan = (code: string) => {
        if (!products) return;
        const match = findProductByScannedCode(code, products);
        
        if (match) {
            const skuString = match.product.sku + (match.variant?.suffix || '');
            setQueue(prev => {
                const existingIdx = prev.findIndex(i => i.skuString === skuString);
                if (existingIdx >= 0) {
                    const updated = [...prev];
                    updated[existingIdx].qty += 1;
                    return updated;
                }
                return [{
                    skuString,
                    product: match.product,
                    variant: match.variant,
                    qty: 1
                }, ...prev];
            });
            showToast(`Προστέθηκε: ${skuString}`, 'success');
        } else {
            showToast(`Άγνωστος κωδικός: ${code}`, 'error');
        }
    };

    const clearQueue = () => {
        setQueue([]);
        showToast("Η λίστα καθαρίστηκε.", "info");
    };

    const handlePrint = () => {
        window.print();
    };

    const handleToggleCatalogSku = (sku: string) => {
        setSelectedSkus((prev) => {
            const next = new Set(prev);
            if (next.has(sku)) next.delete(sku);
            else next.add(sku);
            return next;
        });
    };

    const handleToggleCatalogAll = () => {
        if (selectedSkus.size === catalogProducts.length) {
            setSelectedSkus(new Set());
        } else {
            setSelectedSkus(new Set(catalogProducts.map((product) => product.sku)));
        }
    };

    const handlePrintCatalog = () => {
        const toPrint = catalogProducts.filter((product) => selectedSkus.has(product.sku));
        if (toPrint.length === 0) {
            showToast('Δεν έχετε επιλέξει προϊόντα για φωτοκατάλογο.', 'info');
            return;
        }

        onPrintPhotoCatalog?.(toPrint);
        showToast(`Στάλθηκαν ${formatNumber(toPrint.length)} προϊόντα για εκτύπωση φωτοκαταλόγου.`, 'success');
    };

    const hasVariants = activeMaster && activeMaster.variants && activeMaster.variants.length > 0;

    // --- VISUALIZERS ---
    const SkuPartVisualizer = ({ text, masterContext }: { text: string, masterContext: Product | null }) => {
        const sized = resolveSkuSizeInput(text, products || []);
        const sizeText = sized.size ? sized.sizeText : '';
        if (sizeText) text = sized.sku;
        masterContext = masterContext || sized.match?.product || null;
        let masterStr = text;
        let suffixStr = '';

        if (masterContext) {
            const masterLen = masterContext.sku.length;
            if (text.startsWith(masterContext.sku)) {
                masterStr = text.slice(0, masterLen);
                suffixStr = text.slice(masterLen);
            }
        } else {
            const split = splitSkuComponents(text);
            masterStr = split.master;
            suffixStr = split.suffix;
        }

        const { finish, stone } = getVariantComponents(suffixStr, masterContext?.gender);
        const fColor = FINISH_COLORS[finish.code] || 'text-slate-400';
        const sColor = STONE_TEXT_COLORS[stone.code] || 'text-emerald-400';

        const renderSuffixChars = () => {
            return suffixStr.split('').map((char, i) => {
                let colorClass = 'text-slate-400';
                if (finish.code && i < finish.code.length) colorClass = fColor;
                else if (stone.code && i >= (suffixStr.length - stone.code.length)) colorClass = sColor;
                return <span key={i} className={colorClass} style={getSkuStoneLetterStyle(stone.code, i - (suffixStr.length - stone.code.length))}>{char}</span>
            });
        };

        return (
            <span>
                <span className="text-slate-900 font-bold">{masterStr}</span>
                <span className="font-bold">{renderSuffixChars()}</span>
                {sizeText && <span className="font-bold text-blue-600" title={`Μέγεθος ${sized.size}`}>{sizeText}</span>}
            </span>
        );
    }

    const SkuVisualizer = () => {
        if (input.includes('-') && !splitSkuSizeInput(input).sizeToken) {
            const parts = input.split('-');
            const start = parts[0];
            const end = parts.slice(1).join('-');
            const startMatch = findProductByScannedCode(start, products || []);
            const endMatch = findProductByScannedCode(end, products || []) || { product: products?.find(p => end.startsWith(p.sku)) || null };

            return (
                <div className="absolute inset-0 border border-transparent pl-3.5 pr-12 pointer-events-none font-mono text-xl tracking-wider flex items-center overflow-hidden whitespace-pre z-20">
                    <SkuPartVisualizer text={start} masterContext={startMatch?.product || null} />
                    <span className="font-bold text-amber-600">-</span>
                    <SkuPartVisualizer text={end} masterContext={endMatch?.product || null} />
                </div>
            );
        }

        return (
            <div className="absolute inset-0 border border-transparent pl-3.5 pr-12 pointer-events-none font-mono text-xl tracking-wider flex items-center overflow-hidden whitespace-pre z-20">
                <SkuPartVisualizer text={input} masterContext={activeMaster} />
            </div>
        );
    };

    if (viewMode === 'preview' && settings) {
        return (
            <div className="bg-white min-h-screen relative">
                <div className="print:hidden fixed top-0 left-0 right-0 z-50 flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 pb-2 pt-[max(0.5rem,env(safe-area-inset-top,0px))]">
                    <Button variant="quiet" icon={ArrowLeft} className="-ml-2 h-11 px-3" onClick={() => setViewMode('list')}>Πίσω</Button>
                    <Button variant="primary" icon={Printer} className="h-11" onClick={handlePrint}>Εκτύπωση</Button>
                </div>

                <div className="pt-[calc(5rem+env(safe-area-inset-top,0px))] pb-10 px-4 print:p-0 print:m-0">
                    <div className="print-area flex flex-wrap content-start">
                        {queue.flatMap(item => Array(item.qty).fill(item)).map((item, idx) => (
                            <div key={idx} className="mb-4 print:mb-0">
                                <BarcodeView
                                settings={settings}
                                    product={item.product}
                                    variant={item.variant}
                                    size={item.size}
                                    width={printFormat === 'retail' ? (settings.retail_barcode_width_mm || 72) : settings.barcode_width_mm} 
                                    height={printFormat === 'retail' ? (settings.retail_barcode_height_mm || 10) : settings.barcode_height_mm} 
                                    format={printFormat}
                                    showPrice={showPrice}
                                    priceTier={priceTier}
                                    codifiedPrice={codifiedPrice}
                                />
                            </div>
                        ))}
                    </div>
                </div>
                
                <style>{`
                    @media print {
                        @page { size: auto; margin: 0 !important; }
                        body { background: white; }
                        .print-area { display: flex; flex-wrap: wrap; }
                        .print\\:hidden { display: none !important; }
                    }
                `}</style>
            </div>
        );
    }

    const labelSettingsSummary = [
        printFormat === 'retail' ? 'Λιανική' : 'Χονδρική',
        showPrice ? `με τιμή ${priceTier === 'retail' ? 'λιανικής ×3' : 'χονδρικής'}` : 'χωρίς τιμή',
        ...(showPrice && codifiedPrice ? ['κωδικοποιημένη'] : []),
    ].join(' · ');
    const queuePieces = queue.reduce((sum, item) => sum + item.qty, 0);
    const allCatalogSelected = selectedSkus.size === catalogProducts.length && catalogProducts.length > 0;

    return (
        <div className="flex h-full min-h-0 flex-col bg-slate-50">
            <MobileScreenHeader
                icon={Printer}
                title="Μαζική Εκτύπωση"
                right={activeTab === 'labels' ? <Button icon={Camera} className="h-11" onClick={() => setShowScanner(true)}>Σάρωση</Button> : undefined}
            />

            <div className="shrink-0 border-b border-slate-200 bg-white px-4">
                <PageTabs<'labels' | 'catalog'>
                    label="Είδος εκτύπωσης"
                    className="border-b-0! [&>button]:h-12"
                    value={activeTab}
                    onChange={setActiveTab}
                    options={[
                        { value: 'labels', label: 'Ετικέτες', icon: Tag },
                        { value: 'catalog', label: 'Φωτοκατάλογος', icon: BookImage },
                    ]}
                />
            </div>

            {activeTab === 'labels' ? (
                <>
                    <div className="shrink-0 border-b border-slate-200 bg-white px-4 py-3">
                        <label className="block">
                            <span className="mb-1.5 block text-xs font-semibold text-slate-600">Κωδικός ή εύρος, π.χ. DA050-DA063</span>
                            <span className="relative block">
                                <SkuVisualizer />
                                <input
                                    ref={inputRef}
                                    type="text"
                                    value={input}
                                    onChange={e => setInput(e.target.value.toUpperCase())}
                                    onKeyDown={e => e.key === 'Enter' && executeSmartAdd()}
                                    placeholder="π.χ. DA100 ή 1005..."
                                    autoCapitalize="characters"
                                    autoCorrect="off"
                                    spellCheck={false}
                                    className="relative z-10 h-12 w-full rounded-xl border border-slate-200 bg-white pl-3.5 pr-12 font-mono text-xl font-bold uppercase tracking-wider text-transparent caret-slate-900 outline-hidden placeholder:text-base placeholder:font-normal placeholder:normal-case placeholder:tracking-normal placeholder:text-slate-400 focus:border-laurel-500 focus:ring-3 focus:ring-laurel-500/15"
                                    autoFocus
                                />
                                {input && (
                                    <button type="button" aria-label="Καθαρισμός κωδικού" onClick={() => setInput('')} className="absolute right-0.5 top-0.5 z-30 grid h-11 w-11 place-items-center rounded-xl text-slate-500 active:bg-slate-100">
                                        <X size={18} aria-hidden />
                                    </button>
                                )}
                            </span>
                        </label>

                        {input.length >= 3 && suggestions.length === 0 && (
                            <div className="mt-3 flex items-end gap-3">
                                <label className="block w-24 shrink-0">
                                    <span className="mb-1.5 block text-xs font-semibold text-slate-600">Ποσότητα</span>
                                    <input
                                        type="number"
                                        inputMode="numeric"
                                        min="1"
                                        value={qty}
                                        onChange={e => setQty(parseInt(e.target.value)||1)}
                                        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); executeSmartAdd(); } }}
                                        className="h-12 w-full rounded-xl border border-slate-200 bg-white px-3 text-center font-black text-xl tabular-nums text-slate-900 outline-hidden focus:border-laurel-500 focus:ring-3 focus:ring-laurel-500/15"
                                    />
                                </label>
                                <Button size="lg" className="flex-1" onClick={executeSmartAdd}>
                                    <Plus size={18} aria-hidden />{' Προσθήκη'}
                                </Button>
                            </div>
                        )}
                    </div>

                    <div className="min-h-0 flex-1 overflow-y-auto">
                        {suggestions.length > 0 && !input.includes('-') ? (
                            <ul aria-label="Προτάσεις" className="divide-y divide-slate-100 border-b border-slate-200 bg-white">
                                {suggestions.map(p => (
                                    <li key={p.sku}>
                                        <button type="button" onClick={() => handleSelectMaster(p)} className="flex min-h-16 w-full items-center gap-3 px-4 py-2 text-left active:bg-slate-50">
                                            <span className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-lg bg-slate-100 text-slate-400">
                                                {p.image_url ? <img src={p.image_url} className="h-full w-full object-cover" alt="" loading="lazy" decoding="async" /> : <ImageIcon size={16} aria-hidden />}
                                            </span>
                                            <span className="min-w-0 flex-1">
                                                <span className="block font-mono text-base font-semibold leading-tight text-slate-900">{p.sku}</span>
                                                <span className="block truncate text-xs text-slate-500">{p.category}</span>
                                            </span>
                                            <ChevronRight size={18} className="shrink-0 text-slate-400" aria-hidden />
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <>
                                <button type="button" onClick={() => setShowLabelSettings(true)} className="flex min-h-14 w-full items-center gap-3 border-b border-slate-200 bg-white px-4 py-2 text-left active:bg-slate-50">
                                    <SlidersHorizontal size={18} className="shrink-0 text-slate-500" aria-hidden />
                                    <span className="min-w-0 flex-1">
                                        <span className="block text-sm font-semibold text-slate-900">Ρυθμίσεις ετικέτας</span>
                                        <span className="block truncate text-xs text-slate-500">{labelSettingsSummary}</span>
                                    </span>
                                    <ChevronRight size={18} className="shrink-0 text-slate-400" aria-hidden />
                                </button>

                                {queue.length > 0 ? (
                                    <>
                                        <div className="mt-2 flex min-h-11 items-center justify-between gap-2 px-4">
                                            <h2 className="text-sm font-semibold text-slate-900">
                                                Ουρά εκτύπωσης <span className="font-medium tabular-nums text-slate-500">{formatCount(queuePieces, 'ετικέτα', 'ετικέτες')}</span>
                                            </h2>
                                            <Button variant="danger-quiet" className="-mr-3 h-11 px-3" onClick={clearQueue}>Καθαρισμός</Button>
                                        </div>
                                        <ul className="divide-y divide-slate-100 border-y border-slate-200 bg-white">
                                            {queue.map((item, idx) => (
                                                <li key={idx} className="flex min-h-14 items-center justify-between gap-3 px-4 py-2">
                                                    <div className="min-w-0">
                                                        <p className="truncate font-mono text-base font-semibold leading-tight text-slate-900">{item.skuString}</p>
                                                        <p className="truncate text-xs text-slate-500">{item.variant?.description || item.product.category}</p>
                                                    </div>
                                                    <span className="shrink-0 text-base font-semibold tabular-nums text-slate-900">x{formatNumber(item.qty)}</span>
                                                </li>
                                            ))}
                                        </ul>
                                    </>
                                ) : (
                                    <EmptyState icon={Tag} title="Η λίστα είναι κενή." hint="Προσθέστε κωδικούς με πληκτρολόγηση ή σάρωση." variant="plain" size="compact" />
                                )}
                            </>
                        )}
                    </div>

                    <div className="shrink-0 border-t border-slate-200 bg-white px-4 py-3">
                        <Button variant="primary" size="lg" className="w-full" onClick={() => setViewMode('preview')} disabled={queue.length === 0}>
                            <Printer size={18} aria-hidden />{' Προεπισκόπηση & Εκτύπωση'}
                        </Button>
                    </div>
                </>
            ) : (
                <>
                    <div className="shrink-0 space-y-2 border-b border-slate-200 bg-white px-4 pb-2 pt-3">
                        <SearchField size="lg" value={catalogSearch} onChange={setCatalogSearch} label="Αναζήτηση SKU ή περιγραφής" placeholder="π.χ. DA050 ή βραχιόλι…" />
                        <div className="flex items-center justify-between gap-2">
                            <FilterChip className="h-11" active={catalogOnlyWithImage} onClick={() => setCatalogOnlyWithImage((prev) => !prev)}>Μόνο με φωτογραφία</FilterChip>
                            <Button variant="quiet" className="-mr-3 h-11 px-3" disabled={catalogProducts.length === 0} onClick={handleToggleCatalogAll}>{allCatalogSelected ? 'Καμία επιλογή' : 'Επιλογή όλων'}</Button>
                        </div>
                    </div>

                    <div className="min-h-0 flex-1 overflow-y-auto">
                        {!products ? (
                            <IliosLoader shape="cards" variant="section" detail="Φωτοκατάλογος" />
                        ) : catalogProducts.length === 0 ? (
                            <EmptyState icon={SearchX} title="Δεν βρέθηκαν προϊόντα για τα τρέχοντα φίλτρα." variant="plain" />
                        ) : (
                            <ul className="divide-y divide-slate-100 border-b border-slate-200 bg-white">
                                {catalogProducts.map((product) => {
                                    const selected = selectedSkus.has(product.sku);
                                    return (
                                        <li key={product.sku} className="[content-visibility:auto] [contain-intrinsic-size:auto_4.5rem]">
                                            <button
                                                type="button"
                                                aria-pressed={selected}
                                                onClick={() => handleToggleCatalogSku(product.sku)}
                                                className={`flex min-h-18 w-full items-center gap-3 px-4 py-2 text-left ${selected ? 'bg-laurel-50' : 'active:bg-slate-50'}`}
                                            >
                                                <span className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-lg bg-slate-100 text-slate-400">
                                                    {product.image_url ? <img src={product.image_url} alt="" className="h-full w-full object-cover" loading="lazy" decoding="async" /> : <ImageIcon size={20} aria-hidden />}
                                                </span>
                                                <span className="min-w-0 flex-1">
                                                    <span className="block font-mono text-base font-semibold leading-tight text-slate-900">{product.sku}</span>
                                                    <span className="mt-0.5 block truncate text-xs text-slate-500">{product.description || product.category}</span>
                                                </span>
                                                <span aria-hidden className={`grid h-6 w-6 shrink-0 place-items-center rounded-md border ${selected ? 'border-laurel-600 bg-laurel-600 text-white' : 'border-slate-300 bg-white'}`}>
                                                    {selected && <Check size={15} />}
                                                </span>
                                            </button>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </div>

                    <div className="shrink-0 border-t border-slate-200 bg-white px-4 py-3">
                        <Button variant="primary" size="lg" icon={Printer} className="w-full" onClick={handlePrintCatalog} disabled={selectedSkus.size === 0}>
                            Εκτύπωση Φωτοκαταλόγου ({formatNumber(selectedSkus.size)})
                        </Button>
                    </div>
                </>
            )}

            {activeMaster && activeTab === 'labels' && (
                <MobileSheet
                    title={<span className="font-mono">{activeMaster.sku}</span>}
                    description={activeMaster.category}
                    onClose={() => setActiveMaster(null)}
                    bodyClassName="pb-2"
                >
                    <div className="flex items-center justify-between gap-3 px-5 py-3">
                        <span className="text-sm font-medium text-slate-900">Ποσότητα</span>
                        <QtyStepper value={qty} onChange={setQty} min={1} />
                    </div>
                    <p className="px-5 pb-2 text-xs text-slate-500">{hasVariants ? 'Πατήστε την παραλλαγή που θα προστεθεί στην ουρά.' : 'Πατήστε τον κωδικό για να προστεθεί στην ουρά.'}</p>
                    <ul className="divide-y divide-slate-100 border-y border-slate-200">
                        {!hasVariants && (
                            <li>
                                <button type="button" onClick={() => handleAddItem(null)} className="flex min-h-14 w-full items-center gap-3 px-5 py-2 text-left active:bg-slate-50">
                                    <span className="flex-1 text-base font-semibold text-slate-900">Βασικό</span>
                                    <Plus size={18} className="shrink-0 text-slate-500" aria-hidden />
                                </button>
                            </li>
                        )}
                        {activeMaster.variants?.map(v => {
                            const { finish, stone } = getVariantComponents(v.suffix, activeMaster.gender);
                            return (
                                <li key={v.suffix}>
                                    <button type="button" onClick={() => handleAddItem(v)} className="flex min-h-14 w-full items-center gap-3 px-5 py-2 text-left active:bg-slate-50">
                                        <span className="min-w-16 shrink-0 font-mono text-base font-bold">
                                            {finish.code && <span className={FINISH_COLORS[finish.code] || 'text-slate-500'}>{finish.code}</span>}
                                            {stone.code && <span className={STONE_TEXT_COLORS[stone.code] || 'text-emerald-600'}><StoneCodeText code={stone.code} /></span>}
                                            {!finish.code && !stone.code && <span className="text-slate-700">{v.suffix || 'Λουστρέ'}</span>}
                                        </span>
                                        <span className="min-w-0 flex-1 truncate text-sm text-slate-600">{v.description || 'Παραλλαγή'}</span>
                                        <Plus size={18} className="shrink-0 text-slate-500" aria-hidden />
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                </MobileSheet>
            )}

            {showLabelSettings && (
                <MobileSheet
                    icon={SlidersHorizontal}
                    title="Ρυθμίσεις ετικέτας"
                    onClose={() => setShowLabelSettings(false)}
                    bodyClassName="p-5 [&_button]:min-h-11 [&_button]:text-sm"
                    footer={<Button variant="primary" size="lg" className="flex-1" onClick={() => setShowLabelSettings(false)}>Έτοιμο</Button>}
                >
                    <LabelPrintSettingsPanel
                        layout="stack"
                        format={printFormat}
                        showPrice={showPrice}
                        priceTier={priceTier}
                        onFormatChange={setPrintFormat}
                        onShowPriceChange={setShowPrice}
                        onPriceTierChange={setPriceTier}
                        codifiedPrice={codifiedPrice}
                        onCodifiedPriceChange={setCodifiedPrice}
                    />
                </MobileSheet>
            )}

            {showScanner && (
                <BarcodeScanner 
                    onScan={handleScan} 
                    onClose={() => setShowScanner(false)} 
                    continuous={true}
                />
            )}
        </div>
    );
}
