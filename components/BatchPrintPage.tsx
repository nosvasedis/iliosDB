import Spinner from './ui/Spinner';
import { ThemeFilter } from './catalog/ProductClassificationFilters';
import { getProductTheme, getReligiousCollectionIds } from '../features/products/productThemes';
import { getProductCategoryOptions, matchesProductCategory } from '../utils/productCategories';
import { getProductCollectionOptions, matchesProductCollection } from '../utils/productCollectionScopes';
import { resolveSkuSizeInput, splitSkuSizeInput } from '../utils/skuSizeInput';
import { useRestartDraft } from '../hooks/useRestartBlocker';
import { getSkuStoneLetterStyle } from '../utils/skuColoring';
import StoneCodeText from './StoneCodeText';
import { formatCount, formatNumber } from '../utils/numberFormat';
import React, { useState, useRef, useMemo, useEffect } from 'react';
import { Product, ProductVariant, Collection } from '../types';
import { Printer, Check, AlertCircle, Camera, FileUp, Plus, History, Trash2, Tag, ImageIcon, RotateCcw, BookImage, Eye } from 'lucide-react';
import { useUI } from './UIProvider';
import BarcodeScanner from './BarcodeScanner';
import BarcodeView from './BarcodeView';
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { extractSkusFromImage } from '../lib/gemini';
import { getVariantComponents, findProductByScannedCode, expandSkuRange, splitSkuComponents } from '../utils/pricingEngine';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/supabase';
import DesktopPageHeader from './DesktopPageHeader';
import { parseBatchLabelInputLine } from '../features/printing/batchLabelInput';
import { buildBatchLabelOverrideKey, buildLabelText, LABEL_PRINT_STORAGE_KEYS, LabelTextOverrides, PrintLabelItem, readLabelPrintSettings } from '../features/printing';
import LabelPrintSettingsPanel from './printing/LabelPrintSettingsPanel';
import LabelPreviewEditModal from './printing/LabelPreviewEditModal';
import { getSizingInfo } from '../utils/sizing';
import EmptyState from './ui/EmptyState';
import { Button, DIALOG, DialogFooter, DialogHeader, Field, IconButton, INPUT, OVERLAY, PageTabs, SearchField } from './ui/kit';
import { useEscapeToClose } from '../hooks/useEscapeToClose';

// Bundle the worker from the installed pdfjs-dist so its version always matches the API.
GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface Props {
    allProducts: Product[];
    allCollections: Collection[];
    setPrintItems: (items: PrintLabelItem[]) => void;
    onPrintPhotoCatalog: (products: Product[]) => void;
    skusText: string;
    setSkusText: (text: string) => void;
}

// COLORS FOR SEGMENTATION (Synced with Inventory)
const FINISH_COLORS: Record<string, string> = {
    'X': 'text-amber-500', // Gold
    'P': 'text-slate-500',  // Patina
    'D': 'text-orange-500', // Two-tone
    'H': 'text-cyan-400',   // Platinum
    '': 'text-slate-400'    // Lustre
};

const STONE_TEXT_COLORS: Record<string, string> = {
    'CI': 'text-yellow-600', 'MUL': 'text-fuchsia-600',
    'KR': 'text-rose-600', 'QN': 'text-slate-900', 'LA': 'text-blue-600', 'TY': 'text-teal-500',
    'TG': 'text-orange-700', 'IA': 'text-red-800', 'BSU': 'text-slate-800', 'GSU': 'text-emerald-800',
    'RSU': 'text-rose-800', 'MA': 'text-emerald-600', 'FI': 'text-slate-400', 'OP': 'text-indigo-500',
    'NF': 'text-green-700', 'CO': 'text-cyan-600', 'TPR': 'text-emerald-500', 'TKO': 'text-rose-600',
    'TMP': 'text-blue-600', 'PCO': 'text-teal-500', 'MCO': 'text-purple-500', 'PAX': 'text-green-600',
    'MAX': 'text-blue-700', 'KAX': 'text-red-700', 'AI': 'text-slate-500', 'AP': 'text-cyan-500',
    'AM': 'text-teal-700', 'AZM': 'text-teal-600', 'LR': 'text-indigo-700', 'SB': 'text-sky-400', 'MP': 'text-blue-400',
    'LE': 'text-slate-400', 'PR': 'text-green-500', 'KO': 'text-red-500', 'MV': 'text-purple-400',
    'RZ': 'text-pink-500', 'AK': 'text-cyan-300', 'XAL': 'text-stone-400', 'SD': 'text-blue-800',
    'AX': 'text-emerald-700'
};

interface ActionLog {
    id: string;
    timestamp: string;
    summary: string;
    details: { sku: string; variant?: string; qty: number; size?: string }[];
}

interface ParsedBatchLabelQueueItem {
    key: string;
    lineIndex: number;
    lineText: string;
    rawSku: string;
    product: Product;
    variant?: ProductVariant;
    quantity: number;
    size?: string;
}

function loadPrintHistory(): ActionLog[] {
    const saved = localStorage.getItem('batch_print_logs');
    if (!saved) return [];
    try {
        const parsed = JSON.parse(saved);
        if (!Array.isArray(parsed)) return [];
        return parsed
            .filter((log: { type?: string }) => !log.type || log.type === 'PRINT')
            .map((log: ActionLog) => ({
                id: String(log.id),
                timestamp: String(log.timestamp),
                summary: String(log.summary || ''),
                details: Array.isArray(log.details) ? log.details : [],
            }))
            .slice(0, 50);
    } catch {
        return [];
    }
}

export default function BatchPrintPage({ allProducts, allCollections, setPrintItems, skusText, setSkusText, onPrintPhotoCatalog }: Props) {
    const { data: settings } = useQuery({ queryKey: ['settings'], queryFn: api.getSettings });

    const [isProcessing, setIsProcessing] = useState(false);
    const [showScanner, setShowScanner] = useState(false);

    // Persistent Settings
    const [labelFormat, setLabelFormat] = useState(() => readLabelPrintSettings().format);
    const [showPrice, setShowPrice] = useState(() => readLabelPrintSettings().showPrice);
    const [priceTier, setPriceTier] = useState(() => readLabelPrintSettings().priceTier);
    const [codifiedPrice, setCodifiedPrice] = useState(() => readLabelPrintSettings().codifiedPrice);

    const fileInputRef = useRef<HTMLInputElement>(null);
    const { showToast } = useUI();

    // ---- TAB STATE ----
    const [activeTab, setActiveTab] = useState<'labels' | 'catalog'>('labels');

    // ---- CATALOG TAB STATE ----
    const [catalogSearch, setCatalogSearch] = useState('');
    const [catalogCollectionId, setCatalogCollectionId] = useState<string>('');
    const [catalogCategory, setCatalogCategory] = useState('');
    const collectionOptions = useMemo(() => getProductCollectionOptions(allProducts || [], allCollections), [allProducts, allCollections]);
    const [catalogGender, setCatalogGender] = useState('');
    const [catalogTheme, setCatalogTheme] = useState('all');
    const religiousIds = useMemo(() => getReligiousCollectionIds(allCollections), [allCollections]);
    const [catalogOnlyWithImage, setCatalogOnlyWithImage] = useState(false);
    const [selectedSkus, setSelectedSkus] = useState<Set<string>>(new Set());

    // Derived: all unique categories
    const allCategories = useMemo(() => {
        return Array.from(new Set(allProducts.filter(p => !p.is_component).map(p => p.category))).sort();
    }, [allProducts]);

    // Derived: filtered products for catalog — sorted A→Z by SKU
    const catalogProducts = useMemo(() => {
        return allProducts.filter(p => {
            if (p.is_component) return false;
            if (catalogOnlyWithImage && !p.image_url) return false;
            if (catalogSearch) {
                const q = catalogSearch.toUpperCase();
                if (!p.sku.toUpperCase().includes(q) && !(p.description || '').toUpperCase().includes(q)) return false;
            }
            if (catalogCollectionId !== '') {
                if (!matchesProductCollection(p, catalogCollectionId)) return false;
            }
            if (!matchesProductCategory(p.category, catalogCategory)) return false;
            if (catalogTheme !== 'all' && getProductTheme(p, religiousIds) !== catalogTheme) return false;
            if (catalogGender && p.gender !== catalogGender) return false;
            return true;
        }).sort((a, b) => a.sku.localeCompare(b.sku));
    }, [allProducts, catalogSearch, catalogCollectionId, catalogCategory, catalogGender, catalogOnlyWithImage, catalogTheme, religiousIds]);

    const handleToggleSelectAll = () => {
        if (selectedSkus.size === catalogProducts.length) {
            setSelectedSkus(new Set());
        } else {
            setSelectedSkus(new Set(catalogProducts.map(p => p.sku)));
        }
    };

    const handleToggleSku = (sku: string) => {
        setSelectedSkus(prev => {
            const next = new Set(prev);
            if (next.has(sku)) next.delete(sku);
            else next.add(sku);
            return next;
        });
    };

    const handlePrintCatalog = () => {
        const toPrint = catalogProducts.filter(p => selectedSkus.has(p.sku));
        if (toPrint.length === 0) {
            showToast('Δεν έχετε επιλέξει κωδικούς για εκτύπωση.', 'error');
            return;
        }
        onPrintPhotoCatalog(toPrint);
        showToast(`Φωτο-κατάλογος με ${formatNumber(toPrint.length)} κωδικούς εστάλη για εκτύπωση.`, 'success');
    };

    // Persistent History
    const [actionLogs, setActionLogs] = useState<ActionLog[]>(loadPrintHistory);
    const [showHistoryModal, setShowHistoryModal] = useState(false);
    const [labelOverrideDrafts, setLabelOverrideDrafts] = useState<Record<string, LabelTextOverrides>>({});
    const [editingLabelKey, setEditingLabelKey] = useState<string | null>(null);

    // Persist changes
    useEffect(() => { localStorage.setItem('batch_print_format', labelFormat); }, [labelFormat]);
    useEffect(() => { localStorage.setItem('batch_print_show_price', String(showPrice)); }, [showPrice]);
    useEffect(() => { localStorage.setItem('batch_print_price_tier', priceTier); }, [priceTier]);
    useEffect(() => { localStorage.setItem(LABEL_PRINT_STORAGE_KEYS.codifiedPrice, String(codifiedPrice)); }, [codifiedPrice]);
    useEffect(() => { localStorage.setItem('batch_print_logs', JSON.stringify(actionLogs)); }, [actionLogs]);
    useEscapeToClose(() => setShowHistoryModal(false), !showHistoryModal);

    // Smart Entry State
    const [scanInput, setScanInput] = useState('');
    const [scanQty, setScanQty] = useState(1);

    // Revamped State for Visuals
    const [candidateProducts, setCandidateProducts] = useState<Product[]>([]);
    const [activeMasterProduct, setActiveMasterProduct] = useState<Product | null>(null);
    const [filteredVariants, setFilteredVariants] = useState<{ variant: ProductVariant, suffix: string, desc: string }[]>([]);
    useRestartDraft('Επεξεργασία ετικέτας', labelOverrideDrafts, { busy: isProcessing });


    const inputRef = useRef<HTMLInputElement>(null);

    const parsedLabelQueue = useMemo(() => {
        const entries: ParsedBatchLabelQueueItem[] = [];
        const notFound: string[] = [];

        skusText.split(/\r?\n/).forEach((line, lineIndex) => {
            if (!line.trim()) return;
            const parsedWithoutSizing = parseBatchLabelInputLine(line);
            if (!parsedWithoutSizing) return;

            const expandedSkus = expandSkuRange(parsedWithoutSizing.rawToken);

            for (const rawSku of expandedSkus) {
                let matchFound = false;
                const resolved = resolveSkuSizeInput(rawSku, allProducts);
                const match = resolved.invalidSize ? null : resolved.match;

                if (match) {
                    const parsed = parseBatchLabelInputLine(line, getSizingInfo(match.product));
                    if (!parsed) continue;

                    const pushEntry = (product: Product, variant?: ProductVariant, entryRawSku = rawSku) => {
                        entries.push({
                            key: buildBatchLabelOverrideKey({
                                lineIndex,
                                rawSku: entryRawSku,
                                quantity: parsed.quantity,
                                size: parsed.size,
                            }),
                            lineIndex,
                            lineText: line,
                            rawSku: entryRawSku,
                            product,
                            variant,
                            quantity: parsed.quantity,
                            size: parsed.size,
                        });
                    };

                    if (match.variant || (!match.product.variants || match.product.variants.length === 0)) {
                        pushEntry(match.product, match.variant);
                        matchFound = true;
                    } else {
                        const variants = match.product.variants || [];
                        const baseVariant = variants.find(v => v.suffix === "");

                        if (baseVariant) {
                            pushEntry(match.product, baseVariant, match.product.sku);
                            matchFound = true;
                        } else if (variants.length > 0) {
                            variants.forEach(v => {
                                pushEntry(match.product, v, match.product.sku + v.suffix);
                            });
                            matchFound = true;
                        }
                    }
                }

                if (!matchFound) {
                    notFound.push(rawSku);
                }
            }
        });

        return { entries, notFound };
    }, [allProducts, skusText]);

    useEffect(() => {
        const activeKeys = new Set(parsedLabelQueue.entries.map(item => item.key));
        setLabelOverrideDrafts(prev => {
            const next = Object.fromEntries(Object.entries(prev).filter(([key]) => activeKeys.has(key)));
            return Object.keys(next).length === Object.keys(prev).length ? prev : next;
        });
        if (editingLabelKey && !activeKeys.has(editingLabelKey)) {
            setEditingLabelKey(null);
        }
    }, [editingLabelKey, parsedLabelQueue.entries]);

    const parseItemsFromText = () => {
        return { items: parsedLabelQueue.entries, notFound: parsedLabelQueue.notFound };
    };

    const handlePrint = () => {
        const { items, notFound } = parseItemsFromText();
        if (items.length === 0) {
            showToast('Δεν βρέθηκαν έγκυροι κωδικοί.', 'error');
            return;
        }

        setIsProcessing(true);
        const printPayload = items.map(i => ({
            product: i.product,
            variant: i.variant,
            quantity: i.quantity,
            size: i.size,
            format: labelFormat,
            showPrice,
            priceTier,
            codifiedPrice,
            labelOverrides: labelOverrideDrafts[i.key],
        }));
        const totalPieces = printPayload.reduce((sum, item) => sum + item.quantity, 0);

        setTimeout(() => {
            setPrintItems(printPayload);
            showToast(`Στάλθηκαν ${formatNumber(totalPieces)} τεμάχια για εκτύπωση ετικετών (${labelFormat === 'retail' ? 'Λιανικής' : 'Χονδρικής'}).`, 'success');
            setActionLogs(prev => [{
                id: Date.now().toString(),
                timestamp: new Date().toISOString(),
                summary: `${formatNumber(totalPieces)} Ετικέτες`,
                details: printPayload.map(i => ({ sku: i.product.sku, variant: i.variant?.suffix, qty: i.quantity, size: i.size })),
            }, ...prev].slice(0, 50));
            if (notFound.length > 0) {
                showToast(`${formatNumber(notFound.length)} κωδικοί δεν βρέθηκαν και παραλείφθηκαν.`, 'warning');
            }
            setIsProcessing(false);
        }, 250);
    };

    // --- REVAMPED SMART INPUT LOGIC ---
    const handleSmartInput = (e: React.ChangeEvent<HTMLInputElement>) => {
        const rawVal = e.target.value.toUpperCase();
        const val = splitSkuSizeInput(rawVal).sku;
        setScanInput(rawVal);

        if (val.length < 2) {
            setCandidateProducts([]);
            setActiveMasterProduct(null);
            setFilteredVariants([]);
            return;
        }

        // Logic split: Range vs Single
        if (val.includes('-')) {
            setCandidateProducts([]);
            setActiveMasterProduct(null);
            setFilteredVariants([]);
            return;
        }

        let bestMaster: Product | null = null;
        let suffixPart = '';

        const exactMaster = allProducts.find(p => p.sku === val);
        const potentialMasters = allProducts.filter(p => val.startsWith(p.sku));
        const longestPrefixMaster = potentialMasters.sort((a, b) => b.sku.length - a.sku.length)[0];

        if (exactMaster) {
            bestMaster = exactMaster;
            suffixPart = '';
        } else if (longestPrefixMaster) {
            bestMaster = longestPrefixMaster;
            suffixPart = val.replace(longestPrefixMaster.sku, '');
        }

        let candidates: Product[] = [];
        if (bestMaster) {
            candidates = [bestMaster];
        } else {
            candidates = allProducts.filter(p => p.sku.startsWith(val)).slice(0, 6);
        }
        setCandidateProducts(candidates);

        if (bestMaster) {
            setActiveMasterProduct(bestMaster);
            if (bestMaster.variants) {
                const validVariants = bestMaster.variants
                    .filter(v => v.suffix.startsWith(suffixPart))
                    .map(v => ({ variant: v, suffix: v.suffix, desc: v.description }));
                setFilteredVariants(validVariants);
            } else {
                setFilteredVariants([]);
            }
        } else {
            setActiveMasterProduct(null);
            setFilteredVariants([]);
        }
    };

    const selectProductCandidate = (product: Product) => {
        setScanInput(product.sku);
        setActiveMasterProduct(product);
        setCandidateProducts([product]);
        if (product.variants) {
            setFilteredVariants(product.variants.map(v => ({ variant: v, suffix: v.suffix, desc: v.description })));
        } else {
            setFilteredVariants([]);
        }
        inputRef.current?.focus();
    };

    const selectSuffix = (suffix: string) => {
        if (activeMasterProduct) {
            const fullCode = activeMasterProduct.sku + suffix + splitSkuSizeInput(scanInput).sizeText;
            setScanInput(fullCode);
            setFilteredVariants([]);
            inputRef.current?.focus();
        }
    };

    const executeSmartAdd = () => {
        if (!scanInput) return;
        const expandedSkus = expandSkuRange(scanInput);
        let addedCount = 0;
        let notFoundCount = 0;
        const validEntries: string[] = [];

        for (const rawSku of expandedSkus) {
            const resolved = resolveSkuSizeInput(rawSku, allProducts);
            const match = resolved.invalidSize ? null : resolved.match;
            if (match) {
                validEntries.push(rawSku);
                addedCount++;
            } else {
                notFoundCount++;
            }
        }

        if (addedCount > 0) {
            const currentLines = skusText.split('\n').filter(l => l.trim());
            const newLines = validEntries.map(sku => `${sku} ${scanQty}`);
            setSkusText([...currentLines, ...newLines].join('\n'));

            setScanInput('');
            setScanQty(1);
            setCandidateProducts([]);
            setActiveMasterProduct(null);
            setFilteredVariants([]);
            inputRef.current?.focus();
            showToast(`Προστέθηκαν ${formatNumber(addedCount)} κωδικοί!`, 'success');
        } else {
            showToast("Δεν βρέθηκαν έγκυροι κωδικοί.", "error");
        }
        if (notFoundCount > 0) {
            showToast(`${formatNumber(notFoundCount)} κωδικοί δεν βρέθηκαν.`, 'warning');
        }
    };

    const handleSmartEntryKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        if (e.ctrlKey || e.metaKey) {
            triggerPrint();
            return;
        }
        executeSmartAdd();
    };

    // --- HISTORY ACTIONS ---
    const handleReloadLog = (log: ActionLog) => {
        const text = log.details.map(d => `${d.sku}${d.variant || ''}${d.size ? `-${d.size}` : ''} ${d.qty}`).join('\n');
        setSkusText(text);
        setShowHistoryModal(false);
        showToast("Η ουρά φορτώθηκε από το ιστορικό.", "success");
    };

    // --- VISUALIZERS ---
    const SkuPartVisualizer = ({ text, masterContext }: { text: string, masterContext: Product | null }) => {
        const sized = resolveSkuSizeInput(text, allProducts);
        const sizeText = sized.size ? sized.sizeText : '';
        if (sizeText) text = sized.sku;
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
                <span className="text-slate-900 font-black">{masterStr}</span>
                <span className="font-black">{renderSuffixChars()}</span>
                {sizeText && <span className="font-black text-blue-600" title={`Μέγεθος ${sized.size}`}>{sizeText}</span>}
            </span>
        );
    }

    const SkuVisualizer = () => {
        if (scanInput.includes('-') && !splitSkuSizeInput(scanInput).sizeToken) {
            const parts = scanInput.split('-');
            const start = parts[0];
            const end = parts.slice(1).join('-');
            const startMatch = findProductByScannedCode(start, allProducts);
            const endMatch = findProductByScannedCode(end, allProducts) || { product: allProducts.find(p => end.startsWith(p.sku)) || null };

            return (
                <div className="absolute inset-0 border border-transparent px-3.5 pointer-events-none font-mono text-xl tracking-wider flex items-center overflow-hidden whitespace-pre z-20">
                    <SkuPartVisualizer text={start} masterContext={startMatch?.product || null} />
                    <span className="font-bold text-amber-600">-</span>
                    <SkuPartVisualizer text={end} masterContext={endMatch?.product || null} />
                </div>
            );
        }
        return (
            <div className="absolute inset-0 border border-transparent px-3.5 pointer-events-none font-mono text-xl tracking-wider flex items-center overflow-hidden whitespace-pre z-20">
                <SkuPartVisualizer text={scanInput} masterContext={activeMasterProduct || resolveSkuSizeInput(scanInput, allProducts).match?.product || null} />
            </div>
        );
    };

    const handlePdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file || file.type !== 'application/pdf') {
            showToast('Παρακαλώ επιλέξτε αρχείο PDF.', 'error');
            return;
        }
        setIsProcessing(true);
        showToast('Ανάλυση PDF... Μπορεί να διαρκέσει λίγο.', 'info');

        try {
            const arrayBuffer = await file.arrayBuffer();
            const typedArray = new Uint8Array(arrayBuffer);
            const pdf = await getDocument({ data: typedArray }).promise;

            const pagePromises: Promise<string>[] = [];
            for (let i = 1; i <= pdf.numPages; i++) {
                const page = await pdf.getPage(i);
                const viewport = page.getViewport({ scale: 2.0 });
                const canvas = document.createElement('canvas');
                canvas.height = viewport.height;
                canvas.width = viewport.width;
                await page.render({ canvas, viewport }).promise;
                const base64Image = canvas.toDataURL('image/jpeg', 0.9);
                pagePromises.push(extractSkusFromImage(base64Image));
            }

            const pagesText = await Promise.all(pagePromises);
            const allExtractedText = pagesText.filter(Boolean).join('\n').trim();

            if (allExtractedText) {
                const newText = (skusText.trim() ? skusText.trim() + '\n' : '') + allExtractedText;
                setSkusText(newText);
                showToast('Οι κωδικοί από το PDF προστέθηκαν!', 'success');
            } else {
                showToast('Δεν εντοπίστηκαν κωδικοί στο PDF.', 'info');
            }

        } catch (err: any) {
            showToast(`Σφάλμα ανάλυσης PDF: ${err.message}`, 'error');
        } finally {
            setIsProcessing(false);
            if (fileInputRef.current) fileInputRef.current.value = '';
        }
    };

    const handleBarcodeScan = (code: string) => {
        const match = findProductByScannedCode(code, allProducts);
        if (match) {
            const targetCode = match.product.sku + (match.variant?.suffix || '');
            const currentLines = skusText.split('\n').filter(l => l.trim());
            setSkusText([...currentLines, `${targetCode} 1`].join('\n'));
            showToast(`Προστέθηκε: ${targetCode}`, 'success');
        } else {
            showToast(`Ο κωδικός ${code} δεν βρέθηκε.`, 'error');
        }
    };

    const editingLabelItem = editingLabelKey
        ? parsedLabelQueue.entries.find(item => item.key === editingLabelKey) || null
        : null;
    const editingLabelOverrides = editingLabelKey ? labelOverrideDrafts[editingLabelKey] || {} : {};
    const labelPreviewWidth = labelFormat === 'retail'
        ? (settings?.retail_barcode_width_mm || 72)
        : (settings?.barcode_width_mm || 40);
    const labelPreviewHeight = labelFormat === 'retail'
        ? (settings?.retail_barcode_height_mm || 10)
        : (settings?.barcode_height_mm || 20);
    const hasLabelOverrides = (key: string) => Boolean(labelOverrideDrafts[key] && Object.keys(labelOverrideDrafts[key]).length > 0);
    const updateEditingLabelOverride = (field: keyof LabelTextOverrides, value: string) => {
        if (!editingLabelKey) return;
        setLabelOverrideDrafts(prev => ({
            ...prev,
            [editingLabelKey]: {
                ...(prev[editingLabelKey] || {}),
                [field]: value,
            },
        }));
    };
    const resetEditingLabelOverride = () => {
        if (!editingLabelKey) return;
        setLabelOverrideDrafts(prev => {
            const next = { ...prev };
            delete next[editingLabelKey];
            return next;
        });
    };

    const readyLineCount = parsedLabelQueue.entries.length;
    const readyPieceCount = parsedLabelQueue.entries.reduce((sum, item) => sum + item.quantity, 0);
    const missingCount = parsedLabelQueue.notFound.length;
    const canPrint = readyLineCount > 0 && !isProcessing;
    const lastPrint = actionLogs[0];
    const formatLabel = labelFormat === 'retail' ? 'Λιανικής' : 'Χονδρικής';
    const triggerPrint = () => {
        if (!canPrint) return;
        handlePrint();
    };

    const queueLineCount = skusText.split('\n').filter(l => l.trim()).length;
    const sampleLabel = parsedLabelQueue.entries[0];
    const allCatalogSelected = selectedSkus.size > 0 && selectedSkus.size === catalogProducts.length;

    return (
        <div className="space-y-5">
            <DesktopPageHeader
                icon={Printer}
                title="Μαζική Εκτύπωση"
                tail={activeTab === 'labels' ? (
                    <Button icon={History} onClick={() => setShowHistoryModal(true)}>Ιστορικό εκτυπώσεων</Button>
                ) : undefined}
                below={(
                    <PageTabs<'labels' | 'catalog'>
                        label="Είδος εκτύπωσης"
                        value={activeTab}
                        onChange={setActiveTab}
                        options={[
                            { value: 'labels', label: 'Ετικέτες', icon: Tag },
                            { value: 'catalog', label: 'Φωτο-κατάλογος', icon: BookImage },
                        ]}
                    />
                )}
            />
            <input type="file" accept=".pdf" ref={fileInputRef} onChange={handlePdfUpload} className="hidden" />

            {/* ==================== LABELS TAB ==================== */}
            {activeTab === 'labels' && (
                <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,1fr)_25rem] 2xl:grid-cols-[minmax(0,1fr)_30rem]">
                    {/* Left: what goes in the queue */}
                    <div className="min-w-0 space-y-5">
                        <section aria-labelledby="smart-entry-title" className="rounded-2xl border border-slate-200 bg-white p-5">
                            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                                <h2 id="smart-entry-title" className="text-base font-semibold text-slate-900">Προσθήκη κωδικών</h2>
                                <div className="flex gap-2">
                                    <Button size="sm" onClick={() => fileInputRef.current?.click()} disabled={isProcessing} title="Εισαγωγή κωδικών από PDF">
                                        {isProcessing ? <Spinner size={14} aria-hidden /> : <FileUp size={14} aria-hidden />}
                                        Από PDF
                                    </Button>
                                    <Button size="sm" icon={Camera} onClick={() => setShowScanner(true)}>Σάρωση</Button>
                                </div>
                            </div>

                            <div className="grid grid-cols-[minmax(0,1fr)_6rem] items-end gap-3 sm:grid-cols-[minmax(0,1fr)_6rem_auto]">
                                <label className="col-span-2 block sm:col-span-1">
                                    <span className="mb-1.5 block text-xs font-semibold text-slate-600">Κωδικός ή εύρος, π.χ. DA050-DA063</span>
                                    <span className="relative block">
                                        <SkuVisualizer />
                                        <input
                                            ref={inputRef}
                                            type="text"
                                            value={scanInput}
                                            onChange={handleSmartInput}
                                            onKeyDown={handleSmartEntryKeyDown}
                                            placeholder="Πληκτρολογήστε..."
                                            title="Μέγεθος μετά τον πλήρη κωδικό: RN001P-62 · Εύρος: DA050-DA063"
                                            className="relative z-10 h-12 w-full rounded-xl border border-slate-200 bg-white px-3.5 font-mono text-xl font-bold uppercase tracking-wider text-transparent caret-slate-900 outline-hidden transition-colors placeholder:text-base placeholder:font-medium placeholder:normal-case placeholder:tracking-normal placeholder:text-slate-400 hover:border-slate-300 focus:border-laurel-500 focus:ring-3 focus:ring-laurel-500/15"
                                        />
                                    </span>
                                </label>

                                <label className="block">
                                    <span className="mb-1.5 block text-xs font-semibold text-slate-600">Ποσότητα</span>
                                    <input
                                        type="number"
                                        min="1"
                                        value={scanQty}
                                        onChange={e => setScanQty(parseInt(e.target.value) || 1)}
                                        onKeyDown={handleSmartEntryKeyDown}
                                        className="h-12 w-full rounded-xl border border-slate-200 bg-white px-3 text-center font-black text-xl tabular-nums text-slate-900 outline-hidden transition-colors hover:border-slate-300 focus:border-laurel-500 focus:ring-3 focus:ring-laurel-500/15"
                                    />
                                </label>

                                <Button size="lg" onClick={executeSmartAdd} disabled={!scanInput}>
                                    <Plus size={18} aria-hidden />{' Προσθήκη'}
                                </Button>
                            </div>

                            {candidateProducts.length > 0 && !scanInput.includes('-') && (
                                <div className="mt-4">
                                    <p className="mb-1.5 text-xs font-semibold text-slate-600">{activeMasterProduct ? 'Επιλεγμένο προϊόν' : 'Προτάσεις'}</p>
                                    <div className="ilios-no-scrollbar flex gap-2 overflow-x-auto pb-1">
                                        {candidateProducts.map(p => {
                                            const isActive = activeMasterProduct?.sku === p.sku;
                                            return (
                                                <button
                                                    key={p.sku}
                                                    type="button"
                                                    aria-pressed={isActive}
                                                    onClick={() => selectProductCandidate(p)}
                                                    className={`flex min-w-44 shrink-0 items-center gap-2.5 rounded-xl border p-1.5 pr-3 text-left transition-colors ${isActive ? 'border-laurel-500 bg-laurel-50' : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'}`}
                                                >
                                                    <span className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-lg bg-slate-100 text-slate-400">
                                                        {p.image_url
                                                            ? <img src={p.image_url} className="h-full w-full object-cover" alt="" loading="lazy" decoding="async" />
                                                            : <ImageIcon size={16} aria-hidden />}
                                                    </span>
                                                    <span className="min-w-0">
                                                        <span className="block font-mono text-sm font-semibold leading-tight text-slate-900">{p.sku}</span>
                                                        <span className="block max-w-32 truncate text-xs text-slate-500">{p.category}</span>
                                                    </span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}

                            {filteredVariants.length > 0 && !scanInput.includes('-') && (
                                <div className="mt-4">
                                    <p className="mb-1.5 text-xs font-semibold text-slate-600">Διαθέσιμες παραλλαγές</p>
                                    <div className="custom-scrollbar flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
                                        {filteredVariants.map(s => {
                                            const { finish, stone } = getVariantComponents(s.suffix, activeMasterProduct?.gender);
                                            const fColor = FINISH_COLORS[finish.code] || 'text-slate-400';
                                            const sColor = STONE_TEXT_COLORS[stone.code] || 'text-emerald-400';

                                            return (
                                                <button
                                                    key={s.suffix}
                                                    type="button"
                                                    onClick={() => selectSuffix(s.suffix)}
                                                    className="flex h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-sm font-bold transition-colors hover:border-slate-300 hover:bg-slate-50"
                                                    title={s.desc}
                                                >
                                                    <span className={fColor}>{finish.code || 'Λουστρέ'}</span>
                                                    {stone.code && <span className={sColor}><StoneCodeText code={stone.code} /></span>}
                                                    <span className="ml-1 text-xs font-normal text-slate-500">{s.desc}</span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}
                        </section>

                        <section aria-labelledby="queue-title" className="rounded-2xl border border-slate-200 bg-white p-5">
                            <div className="mb-3 flex items-center justify-between gap-3">
                                <div>
                                    <h2 id="queue-title" className="text-base font-semibold text-slate-900">
                                        Ουρά εκτύπωσης <span className="text-sm font-medium tabular-nums text-slate-500">{formatCount(queueLineCount, 'γραμμή', 'γραμμές')}</span>
                                    </h2>
                                    <p className="text-xs text-slate-500">Ένας κωδικός ανά γραμμή, με την ποσότητα δίπλα. Ctrl+Enter για εκτύπωση.</p>
                                </div>
                                <IconButton icon={Trash2} label="Καθαρισμός ουράς" danger onClick={() => setSkusText('')} disabled={!skusText.trim()} />
                            </div>
                            <textarea
                                value={skusText}
                                onChange={(e) => setSkusText(e.target.value)}
                                onKeyDown={(e) => {
                                    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                                        e.preventDefault();
                                        triggerPrint();
                                    }
                                }}
                                rows={10}
                                aria-labelledby="queue-title"
                                spellCheck={false}
                                className={`${INPUT} custom-scrollbar block min-h-52 p-3.5 font-mono leading-relaxed`}
                                placeholder={`Προσθέστε κωδικούς παραπάνω ή πληκτρολογήστε εδώ...\nRN001P-62 2\nDA050-DA063 2\nXR2020 5`}
                            />
                        </section>

                        <section aria-labelledby="label-settings-title" className="rounded-2xl border border-slate-200 bg-white p-5">
                            <h2 id="label-settings-title" className="mb-3 text-base font-semibold text-slate-900">Ρυθμίσεις ετικέτας</h2>
                            <LabelPrintSettingsPanel
                                layout="inline"
                                format={labelFormat}
                                showPrice={showPrice}
                                priceTier={priceTier}
                                onFormatChange={setLabelFormat}
                                onShowPriceChange={setShowPrice}
                                onPriceTierChange={setPriceTier}
                                codifiedPrice={codifiedPrice}
                                onCodifiedPriceChange={setCodifiedPrice}
                            />
                        </section>
                    </div>

                    {/* Right: what will come out of the printer, with the button that prints it */}
                    <section aria-labelledby="label-result-title" className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white lg:sticky lg:top-0 lg:max-h-[calc(100dvh-3rem)]">
                        <div className="flex shrink-0 items-baseline justify-between gap-3 border-b border-slate-200 px-4 py-3">
                            <h2 id="label-result-title" className="text-base font-semibold text-slate-900">Προεπισκόπηση</h2>
                            {readyLineCount > 0 && (
                                <p className="text-sm tabular-nums text-slate-500">
                                    {formatCount(readyLineCount, 'κωδικός', 'κωδικοί')} · {formatLabel}
                                </p>
                            )}
                        </div>

                        {sampleLabel && (
                            <div className="shrink-0 overflow-x-auto border-b border-slate-200 bg-slate-100 p-4">
                                <div className="mx-auto w-fit border border-slate-300 bg-white">
                                    <BarcodeView
                                        settings={settings}
                                        product={sampleLabel.product}
                                        variant={sampleLabel.variant}
                                        width={labelPreviewWidth}
                                        height={labelPreviewHeight}
                                        format={labelFormat}
                                        size={sampleLabel.size}
                                        showPrice={showPrice}
                                        priceTier={priceTier}
                                        codifiedPrice={codifiedPrice}
                                        labelOverrides={labelOverrideDrafts[sampleLabel.key]}
                                    />
                                </div>
                            </div>
                        )}

                        {(readyLineCount > 0 || missingCount > 0) ? (
                            <div className="custom-scrollbar max-h-96 min-h-24 divide-y divide-slate-100 overflow-y-auto lg:max-h-none lg:flex-1">
                                {parsedLabelQueue.notFound.map((rawSku, index) => (
                                    <div key={`missing-${rawSku}-${index}`} className="flex items-center gap-3 bg-red-50 px-4 py-2.5">
                                        <AlertCircle size={16} className="shrink-0 text-red-700" aria-hidden />
                                        <div className="min-w-0 flex-1">
                                            <p className="truncate font-mono text-sm font-semibold text-red-700">{rawSku}</p>
                                            <p className="text-xs text-red-700">Δεν βρέθηκε προϊόν για προεπισκόπηση ή εκτύπωση.</p>
                                        </div>
                                    </div>
                                ))}
                                {parsedLabelQueue.entries.map(item => {
                                    const text = buildLabelText({
                                        settings,
                                        product: item.product,
                                        variant: item.variant,
                                        format: labelFormat,
                                        size: item.size,
                                        showPrice,
                                        priceTier,
                                        codifiedPrice,
                                        overrides: labelOverrideDrafts[item.key],
                                    });
                                    const edited = hasLabelOverrides(item.key);

                                    return (
                                        <div key={item.key} className="flex items-center gap-3 py-1.5 pl-4 pr-2 transition-colors hover:bg-slate-50">
                                            <div className="min-w-0 flex-1">
                                                <p className="flex items-center gap-2">
                                                    <span className="truncate font-mono text-sm font-semibold text-slate-900">{text.displaySku}</span>
                                                    {item.size && <span className="shrink-0 text-xs font-medium text-slate-600">Μέγ. {item.size}</span>}
                                                    {edited && <span className="shrink-0 text-xs font-semibold text-laurel-700">Επεξεργασμένη</span>}
                                                </p>
                                                <p className="truncate text-xs text-slate-500">{text.stone || item.variant?.description || item.product.category}</p>
                                            </div>
                                            <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-900">x{formatNumber(item.quantity)}</span>
                                            <IconButton icon={Eye} label="Προεπισκόπηση / επεξεργασία ετικέτας" size="sm" onClick={() => setEditingLabelKey(item.key)} />
                                        </div>
                                    );
                                })}
                            </div>
                        ) : (
                            <EmptyState icon={Tag} title="Η ουρά είναι άδεια" hint="Προσθέστε κωδικούς με πληκτρολόγηση, σάρωση ή από PDF." variant="plain" size="compact" />
                        )}

                        <div className="shrink-0 space-y-2.5 border-t border-slate-200 bg-slate-50 p-4">
                            {missingCount > 0 && (
                                <p className="flex items-start gap-2 text-sm font-medium text-red-700">
                                    <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden />
                                    {missingCount === 1 ? '1 κωδικός δεν βρέθηκε και θα παραλειφθεί.' : `${formatNumber(missingCount)} κωδικοί δεν βρέθηκαν και θα παραλειφθούν.`}
                                </p>
                            )}
                            <Button variant="primary" size="lg" onClick={triggerPrint} disabled={!canPrint} className="w-full">
                                {isProcessing ? <Spinner size={18} aria-hidden /> : <Printer size={18} aria-hidden />}
                                {isProcessing
                                    ? 'Προετοιμασία...'
                                    : readyPieceCount > 0
                                        ? `Εκτύπωση ${formatCount(readyPieceCount, 'ετικέτας', 'ετικετών')}`
                                        : 'Εκτύπωση ετικετών'}
                            </Button>
                            {lastPrint && (
                                <button
                                    type="button"
                                    onClick={() => handleReloadLog(lastPrint)}
                                    title="Επαναφορά της τελευταίας εκτύπωσης στην ουρά"
                                    className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-slate-600 transition-colors hover:bg-slate-200/60 hover:text-slate-900"
                                >
                                    <RotateCcw size={14} className="shrink-0" aria-hidden />
                                    <span className="min-w-0 truncate">Επαναφορά τελευταίας: <span className="font-semibold">{lastPrint.summary}</span></span>
                                </button>
                            )}
                        </div>
                    </section>
                </div>
            )}

            {activeTab === 'labels' && showHistoryModal && (
                <div className={`fixed inset-0 z-150 flex items-center justify-center p-4 ${OVERLAY}`} onClick={() => setShowHistoryModal(false)}>
                    <div role="dialog" aria-modal="true" aria-labelledby="batch-print-history-title" className={`${DIALOG} h-[80dvh] w-full max-w-lg`} onClick={(event) => event.stopPropagation()}>
                        <DialogHeader
                            icon={History}
                            titleId="batch-print-history-title"
                            title="Ιστορικό εκτυπώσεων"
                            onClose={() => setShowHistoryModal(false)}
                        />
                        <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto">
                            {actionLogs.length > 0 ? (
                                <ul className="divide-y divide-slate-100">
                                    {actionLogs.map(log => (
                                        <li key={log.id} className="px-5 py-3">
                                            <div className="flex items-center gap-3">
                                                <div className="min-w-0 flex-1">
                                                    <p className="text-sm font-semibold text-slate-900">{log.summary}</p>
                                                    <p className="text-xs tabular-nums text-slate-500">
                                                        {new Date(log.timestamp).toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })}
                                                    </p>
                                                </div>
                                                <Button size="sm" icon={RotateCcw} onClick={() => handleReloadLog(log)} title="Επαναφόρτωση στην ουρά">Στην ουρά</Button>
                                            </div>
                                            <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 font-mono text-xs text-slate-700">
                                                {log.details.map((d, i) => (
                                                    <span key={i}>
                                                        {d.sku}{d.variant}{d.size && <span className="text-blue-600">-{d.size}</span>} <span className="text-slate-500">x{formatNumber(d.qty)}</span>
                                                    </span>
                                                ))}
                                            </div>
                                        </li>
                                    ))}
                                </ul>
                            ) : (
                                <EmptyState icon={History} title="Το ιστορικό είναι άδειο." variant="plain" className="h-full" />
                            )}
                        </div>
                        <DialogFooter>
                            <Button
                                variant="danger-quiet"
                                icon={Trash2}
                                className="mr-auto"
                                onClick={() => { localStorage.removeItem('batch_print_logs'); setActionLogs([]); }}
                                disabled={actionLogs.length === 0}
                            >
                                Καθαρισμός ιστορικού
                            </Button>
                            <Button onClick={() => setShowHistoryModal(false)}>Κλείσιμο</Button>
                        </DialogFooter>
                    </div>
                </div>
            )}
            {activeTab === 'labels' && showScanner && <BarcodeScanner onScan={handleBarcodeScan} onClose={() => setShowScanner(false)} continuous={true} />}

            {/* ==================== PHOTO CATALOG TAB ==================== */}
            {activeTab === 'catalog' && (
                <div className="space-y-4">
                    <div className="grid grid-cols-2 items-end gap-3 lg:grid-cols-[minmax(0,1.6fr)_repeat(4,minmax(0,1fr))]">
                        <div className="col-span-2 lg:col-span-1">
                            <p className="mb-1.5 text-xs font-semibold text-slate-600">Αναζήτηση</p>
                            <SearchField value={catalogSearch} onChange={setCatalogSearch} label="Αναζήτηση SKU ή περιγραφής" placeholder="π.χ. DA050 ή βραχιόλι…" />
                        </div>
                        <Field label="Συλλογή">
                            <select value={catalogCollectionId} onChange={e => setCatalogCollectionId(e.target.value)} className={`${INPUT} h-10`}>
                                <option value="">Όλες</option>
                                {collectionOptions.map(c => (
                                    <option key={c.id} value={c.id}>{c.name}</option>
                                ))}
                            </select>
                        </Field>
                        <Field label="Κατηγορία">
                            <select value={catalogCategory} onChange={e => setCatalogCategory(e.target.value)} className={`${INPUT} h-10`}>
                                <option value="">Όλες</option>
                                {getProductCategoryOptions(allCategories).map(c => (
                                    <option key={c.value} value={c.value}>{'　'.repeat(c.depth)}{c.label}</option>
                                ))}
                            </select>
                        </Field>
                        <ThemeFilter value={catalogTheme} onChange={setCatalogTheme} />
                        <Field label="Φύλο">
                            <select value={catalogGender} onChange={e => setCatalogGender(e.target.value)} className={`${INPUT} h-10`}>
                                <option value="">Όλα</option>
                                <option value="Women">Γυναικεία</option>
                                <option value="Men">Ανδρικά</option>
                                <option value="Unisex">Unisex</option>
                            </select>
                        </Field>
                    </div>

                    <section aria-label="Προϊόντα φωτο-καταλόγου" className="rounded-2xl border border-slate-200 bg-white">
                        {/* Stays in view while choosing: how many are selected and the button that prints them. */}
                        <div className="sticky top-0 z-20 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-t-2xl border-b border-slate-200 bg-white px-4 py-3">
                            <label className="flex cursor-pointer items-center gap-2.5 text-sm text-slate-700">
                                <input
                                    type="checkbox"
                                    aria-label="Επιλογή όλων των αποτελεσμάτων"
                                    checked={allCatalogSelected}
                                    ref={(el) => { if (el) el.indeterminate = selectedSkus.size > 0 && !allCatalogSelected; }}
                                    onChange={handleToggleSelectAll}
                                    className="h-4 w-4 accent-ink"
                                />
                                <span className="tabular-nums">
                                    <strong className="font-semibold text-slate-900">{formatNumber(selectedSkus.size)}</strong> επιλεγμένα από {formatCount(catalogProducts.length, 'αποτέλεσμα', 'αποτελέσματα')}
                                </span>
                            </label>
                            <label className="flex cursor-pointer items-center gap-2.5 text-sm text-slate-700">
                                <input type="checkbox" checked={catalogOnlyWithImage} onChange={() => setCatalogOnlyWithImage(v => !v)} className="h-4 w-4 accent-ink" />
                                Μόνο με εικόνα
                            </label>
                            <Button variant="primary" icon={Printer} onClick={handlePrintCatalog} disabled={selectedSkus.size === 0} className="ml-auto">
                                Εκτύπωση Φωτο-καταλόγου ({formatNumber(selectedSkus.size)})
                            </Button>
                        </div>

                        {catalogProducts.length === 0 ? (
                            <EmptyState icon={ImageIcon} title="Δεν βρέθηκαν προϊόντα με τα επιλεγμένα φίλτρα." variant="plain" />
                        ) : (
                            <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 2xl:grid-cols-8">
                                {catalogProducts.map(product => {
                                    const isSelected = selectedSkus.has(product.sku);
                                    const variantCount = product.variants?.length || 0;
                                    return (
                                        <button
                                            key={product.sku}
                                            type="button"
                                            aria-pressed={isSelected}
                                            onClick={() => handleToggleSku(product.sku)}
                                            className={`relative overflow-hidden rounded-xl border bg-white text-left transition-colors ${isSelected ? 'border-laurel-500 ring-2 ring-laurel-500/30' : 'border-slate-200 hover:border-slate-400'}`}
                                        >
                                            <span className={`absolute right-2 top-2 z-10 grid h-5 w-5 place-items-center rounded-md border ${isSelected ? 'border-laurel-600 bg-laurel-600 text-white' : 'border-slate-300 bg-white'}`} aria-hidden>
                                                {isSelected && <Check size={13} />}
                                            </span>
                                            <span className="grid aspect-square place-items-center overflow-hidden bg-slate-100 text-slate-400">
                                                {product.image_url
                                                    ? <img src={product.image_url} alt={product.sku} className="h-full w-full object-cover" loading="lazy" decoding="async" />
                                                    : <ImageIcon size={28} aria-hidden />}
                                            </span>
                                            <span className="block p-2.5">
                                                <span className="block truncate font-mono text-sm font-semibold leading-tight text-slate-900">{product.sku}</span>
                                                <span className="mt-0.5 block truncate text-xs text-slate-500">{product.category}</span>
                                                {variantCount > 0 && <span className="block text-xs text-slate-500">{formatCount(variantCount, 'παραλλαγή', 'παραλλαγές')}</span>}
                                            </span>
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                    </section>
                </div>
            )}

            {editingLabelItem && (
                <LabelPreviewEditModal
                    settings={settings}
                    product={editingLabelItem.product}
                    variant={editingLabelItem.variant}
                    size={editingLabelItem.size}
                    format={labelFormat}
                    showPrice={showPrice}
                    priceTier={priceTier}
                    codifiedPrice={codifiedPrice}
                    width={labelPreviewWidth}
                    height={labelPreviewHeight}
                    overrides={editingLabelOverrides}
                    onChangeField={updateEditingLabelOverride}
                    onReset={resetEditingLabelOverride}
                    onClose={() => setEditingLabelKey(null)}
                />
            )}
        </div>
    );
}
