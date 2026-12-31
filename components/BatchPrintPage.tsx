import { priceVisibilityKey } from '../features/printing/labelPrintSettings';
import ProductPhoto from './products/ProductPhoto';
import { productTraitTest } from '../utils/skuTraits';
import Spinner from './ui/Spinner';
import { ThemeFilter } from './catalog/ProductClassificationFilters';
import { getProductTheme, getReligiousCollectionIds } from '../features/products/productThemes';
import { getProductCategoryOptions, matchesProductCategory } from '../utils/productCategories';
import { getProductCollectionOptions, matchesProductCollection } from '../utils/productCollectionScopes';
import { resolveSkuSizeInput, splitSkuSizeInput } from '../utils/skuSizeInput';
import { useRestartDraft } from '../hooks/useRestartBlocker';
import { getSkuStoneLetterStyle } from '../utils/skuColoring';
import { formatCount, formatNumber } from '../utils/numberFormat';
import React, { useState, useRef, useMemo, useEffect } from 'react';
import { Product, Collection } from '../types';
import { Printer, Check, AlertCircle, Camera, FileUp, Plus, History, Trash2, Tag, ImageIcon, RotateCcw, BookImage, List, TextCursorInput, Undo2 } from 'lucide-react';
import { useUI } from './UIProvider';
import BarcodeScanner from './BarcodeScanner';
import BarcodeView from './BarcodeView';
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { extractSkusFromImage } from '../lib/gemini';
import { getVariantComponents, findProductByScannedCode, splitSkuComponents } from '../utils/pricingEngine';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/supabase';
import DesktopPageHeader from './DesktopPageHeader';
import {
    addToBatchQueue, batchItemCode, buildBatchCodeIndex, findBatchMaster, getBatchFinishGroups, parseBatchQueue, resolveBatchEntry, serializeBatchQueue,
    BatchCodeMatch, BatchQueueEntry, BatchQueueItem, LABEL_PRINT_STORAGE_KEYS, LabelTextOverrides, PrintLabelItem, readLabelPrintSettings,
} from '../features/printing';
import BatchQueueList, { BatchQueueFinishSummary, FinishGroupButtons, VariantAddChips } from './printing/BatchQueueList';
import LabelPrintSettingsPanel from './printing/LabelPrintSettingsPanel';
import LabelPreviewEditModal from './printing/LabelPreviewEditModal';
import { matchSkuSize } from '../utils/skuSizeInput';
import { getSizingInfo } from '../utils/sizing';
import EmptyState from './ui/EmptyState';
import { Button, DIALOG, DialogFooter, DialogHeader, Field, IconButton, INPUT, OVERLAY, PageTabs, SearchField, SegmentedControl } from './ui/kit';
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
                const hasTraits = productTraitTest(catalogSearch);
                if (hasTraits ? !hasTraits(p) : !p.sku.toUpperCase().includes(q) && !(p.description || '').toUpperCase().includes(q)) return false;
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
    useEffect(() => { localStorage.setItem(priceVisibilityKey(labelFormat), String(showPrice)); }, [labelFormat, showPrice]);
    useEffect(() => { localStorage.setItem('batch_print_price_tier', priceTier); }, [priceTier]);
    useEffect(() => { localStorage.setItem(LABEL_PRINT_STORAGE_KEYS.codifiedPrice, String(codifiedPrice)); }, [codifiedPrice]);
    useEffect(() => { localStorage.setItem('batch_print_logs', JSON.stringify(actionLogs)); }, [actionLogs]);
    useEscapeToClose(() => setShowHistoryModal(false), !showHistoryModal);

    // Smart Entry State
    const [scanInput, setScanInput] = useState('');
    const [scanQty, setScanQty] = useState(1);

    useRestartDraft('Επεξεργασία ετικέτας', labelOverrideDrafts, { busy: isProcessing });


    const inputRef = useRef<HTMLInputElement>(null);

    const codeIndex = useMemo(() => buildBatchCodeIndex(allProducts), [allProducts]);
    const queueLines = useMemo(() => parseBatchQueue(skusText, codeIndex), [skusText, codeIndex]);
    const queueItems = useMemo(() => queueLines.filter((line): line is BatchQueueEntry => line.kind === 'item'), [queueLines]);
    const missingCount = queueLines.length - queueItems.length;
    const [queueView, setQueueView] = useState<'list' | 'text'>('list');
    /** The queue before the last removal. Offered only while nothing else has changed since. */
    const [undo, setUndo] = useState<{ text: string; drafts: Record<string, LabelTextOverrides>; after: string } | null>(null);

    const replaceQueue = (text: string, drafts: Record<string, LabelTextOverrides> = {}) => {
        setUndo({ text: skusText, drafts: labelOverrideDrafts, after: text });
        setSkusText(text);
        setLabelOverrideDrafts(drafts);
    };

    const addToQueue = (items: BatchQueueItem[]) => setSkusText(serializeBatchQueue(addToBatchQueue(queueLines, items)));

    const removeFromQueue = (keys: string[]) => {
        const removed = new Set(keys);
        const kept = queueLines.filter(line => !removed.has(line.key));
        const text = serializeBatchQueue(kept);
        // A repeated code can move up one place, so carry each label edit over to its line's new key.
        const drafts: Record<string, LabelTextOverrides> = {};
        parseBatchQueue(text, codeIndex).forEach((line, index) => {
            const draft = labelOverrideDrafts[kept[index]?.key];
            if (draft) drafts[line.key] = draft;
        });
        replaceQueue(text, drafts);
    };

    const setQueueQuantity = (key: string, quantity: number) =>
        setSkusText(serializeBatchQueue(queueLines.map(line => line.kind === 'item' && line.key === key ? { ...line, quantity } : line)));

    useEffect(() => {
        const activeKeys = new Set(queueItems.map(item => item.key));
        setLabelOverrideDrafts(prev => {
            const next = Object.fromEntries(Object.entries(prev).filter(([key]) => activeKeys.has(key)));
            return Object.keys(next).length === Object.keys(prev).length ? prev : next;
        });
        if (editingLabelKey && !activeKeys.has(editingLabelKey)) {
            setEditingLabelKey(null);
        }
    }, [editingLabelKey, queueItems]);

    const handlePrint = () => {
        if (queueItems.length === 0) {
            showToast('Δεν βρέθηκαν έγκυροι κωδικοί.', 'error');
            return;
        }

        setIsProcessing(true);
        const printPayload = queueItems.map(i => ({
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
            setActionLogs(prev => [{
                id: Date.now().toString(),
                timestamp: new Date().toISOString(),
                summary: `${formatNumber(totalPieces)} Ετικέτες`,
                details: printPayload.map(i => ({ sku: i.product.sku, variant: i.variant?.suffix, qty: i.quantity, size: i.size })),
            }, ...prev].slice(0, 50));
            if (missingCount > 0) {
                showToast(`${formatCount(missingCount, 'κωδικός δεν βρέθηκε και παραλείφθηκε', 'κωδικοί δεν βρέθηκαν και παραλείφθηκαν')}.`, 'warning');
            }
            setIsProcessing(false);
        }, 250);
    };

    // --- SMART ENTRY ---
    const typedCode = splitSkuSizeInput(scanInput);
    const isRange = typedCode.sku.includes('-');
    const typedMaster = typedCode.sku.length < 2 || isRange ? null : findBatchMaster(typedCode.sku, codeIndex);
    const activeMasterProduct = typedMaster?.product || null;
    const typedEntries = useMemo(() => scanInput.trim().length < 2 ? [] : resolveBatchEntry(scanInput, codeIndex), [scanInput, codeIndex]);
    const typedItems: BatchQueueItem[] = typedEntries.flatMap(entry => entry.matches.map(match => ({ ...match, size: entry.size, quantity: scanQty })));
    const typedMissing = typedEntries.filter(entry => entry.matches.length === 0).length;
    const finishGroups = useMemo(() => activeMasterProduct ? getBatchFinishGroups(activeMasterProduct, codeIndex) : [], [activeMasterProduct, codeIndex]);
    const variantChoices: BatchCodeMatch[] = !typedMaster ? []
        : !typedMaster.tail ? finishGroups.flatMap(group => group.matches)
            : typedItems.length > 0 ? typedItems
                : (typedMaster.product.variants || [])
                    .filter(variant => variant.suffix.startsWith(typedMaster.tail))
                    .map(variant => ({ product: typedMaster.product, variant }));
    const candidateProducts = useMemo(() => {
        if (activeMasterProduct) return [activeMasterProduct];
        if (typedCode.sku.length < 2 || isRange) return [];
        const byCode = allProducts.filter(p => p.sku.startsWith(typedCode.sku)).slice(0, 6);
        const hasTraits = byCode.length === 0 ? productTraitTest(typedCode.sku) : null;
        return hasTraits ? allProducts.filter(p => !p.is_component && hasTraits(p)).slice(0, 6) : byCode;
    }, [activeMasterProduct, allProducts, isRange, typedCode.sku]);

    const selectProductCandidate = (product: Product) => {
        setScanInput(product.sku);
        inputRef.current?.focus();
    };

    /** From the buttons under the field: the typed code stays, so more variants can follow. */
    const addMatches = (matches: BatchCodeMatch[]) => {
        const items = matches.map(match => ({
            product: match.product,
            variant: match.variant,
            size: matchSkuSize(typedCode.sizeToken, getSizingInfo(match.product)),
            quantity: scanQty,
        }));
        addToQueue(items);
        showToast(items.length === 1 ? `Προστέθηκε: ${batchItemCode(items[0])}` : `Προστέθηκαν ${formatNumber(items.length)} παραλλαγές.`, 'success');
        inputRef.current?.focus();
    };

    const executeSmartAdd = () => {
        if (!scanInput.trim()) return;
        if (typedItems.length > 0) {
            addToQueue(typedItems);
            setScanInput('');
            setScanQty(1);
            inputRef.current?.focus();
            showToast(typedItems.length === 1 ? `Προστέθηκε: ${batchItemCode(typedItems[0])}` : `Προστέθηκαν ${formatNumber(typedItems.length)} παραλλαγές.`, 'success');
        } else {
            showToast("Δεν βρέθηκαν έγκυροι κωδικοί.", "error");
        }
        if (typedMissing > 0) {
            showToast(`${formatCount(typedMissing, 'κωδικός δεν βρέθηκε', 'κωδικοί δεν βρέθηκαν')}.`, 'warning');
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
        replaceQueue(text);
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
            addToQueue([{ ...match, quantity: 1 }]);
            showToast(`Προστέθηκε: ${batchItemCode(match)}`, 'success');
        } else {
            showToast(`Ο κωδικός ${code} δεν βρέθηκε.`, 'error');
        }
    };

    const editingLabelItem = editingLabelKey
        ? queueItems.find(item => item.key === editingLabelKey) || null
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

    const readyLineCount = queueItems.length;
    const readyPieceCount = queueItems.reduce((sum, item) => sum + item.quantity, 0);
    const canPrint = readyLineCount > 0 && !isProcessing;
    const lastPrint = actionLogs[0];
    const formatLabel = labelFormat === 'retail' ? 'Λιανικής' : 'Χονδρικής';
    const triggerPrint = () => {
        if (!canPrint) return;
        handlePrint();
    };

    const sampleLabel = queueItems[0];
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
                                    <span className="mb-1.5 block text-xs font-semibold text-slate-600">Κωδικός, φινίρισμα ή εύρος, π.χ. RN036P για όλες τις πατίνες</span>
                                    <span className="relative block">
                                        <SkuVisualizer />
                                        <input
                                            ref={inputRef}
                                            type="text"
                                            value={scanInput}
                                            onChange={e => setScanInput(e.target.value.toUpperCase())}
                                            onKeyDown={handleSmartEntryKeyDown}
                                            placeholder="Πληκτρολογήστε..."
                                            title="Όλες οι πατίνες: RN036P · Μία παραλλαγή: RN036PKR · Μέγεθος: RN001P-62 · Εύρος: DA050-DA063"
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
                                    <Plus size={18} aria-hidden />{typedItems.length > 1 ? ` Προσθήκη ${formatNumber(typedItems.length)}` : ' Προσθήκη'}
                                </Button>
                            </div>

                            {isRange && typedItems.length > 0 && (
                                <p className="mt-3 text-sm text-slate-600">
                                    Το εύρος έχει {formatCount(typedItems.length, 'παραλλαγή', 'παραλλαγές')}{typedMissing > 0 && ` · ${formatCount(typedMissing, 'κωδικός δεν υπάρχει', 'κωδικοί δεν υπάρχουν')}`}.
                                </p>
                            )}

                            {candidateProducts.length > 0 && (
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
                                                            ? <ProductPhoto sku={p.sku} tabIndex={-1} src={p.image_url} className="h-full w-full object-cover" alt="" loading="lazy" decoding="async" />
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

                            {variantChoices.length > 0 && (
                                <div className="mt-4 space-y-2.5">
                                    {!typedMaster?.tail && <FinishGroupButtons groups={finishGroups} onAdd={addMatches} />}
                                    <p className="text-xs font-semibold text-slate-600">
                                        {typedMaster?.tail && typedItems.length > 1
                                            ? `Enter: μπαίνουν και οι ${formatNumber(typedItems.length)}. Για μία μόνο, πατήστε την.`
                                            : 'Πατήστε μια παραλλαγή για να μπει στην ουρά'}
                                    </p>
                                    <VariantAddChips matches={variantChoices} onAdd={addMatches} />
                                </div>
                            )}
                        </section>

                        <section aria-labelledby="queue-title" className="rounded-2xl border border-slate-200 bg-white p-5">
                            <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                                <div className="space-y-1">
                                    <h2 id="queue-title" className="text-base font-semibold text-slate-900">
                                        Ουρά εκτύπωσης <span className="text-sm font-medium tabular-nums text-slate-500">{formatCount(readyPieceCount, 'ετικέτα', 'ετικέτες')}</span>
                                    </h2>
                                    <BatchQueueFinishSummary lines={queueLines} />
                                </div>
                                <div className="flex items-center gap-1.5">
                                    {undo && undo.after === skusText && (
                                        <Button size="sm" icon={Undo2} onClick={() => { setSkusText(undo.text); setLabelOverrideDrafts(undo.drafts); setUndo(null); }}>Αναίρεση</Button>
                                    )}
                                    <SegmentedControl<'list' | 'text'>
                                        label="Προβολή ουράς"
                                        size="sm"
                                        value={queueView}
                                        onChange={setQueueView}
                                        options={[
                                            { value: 'list', label: 'Λίστα', icon: List },
                                            { value: 'text', label: 'Κείμενο', icon: TextCursorInput },
                                        ]}
                                    />
                                    <IconButton icon={Trash2} label="Καθαρισμός ουράς" danger onClick={() => replaceQueue('')} disabled={!skusText.trim()} />
                                </div>
                            </div>
                            {queueView === 'text' ? (
                                <>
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
                                        placeholder={`Ένας κωδικός ανά γραμμή, με την ποσότητα δίπλα\nRN001P-62 2\nDA050-DA063 2\nXR2020 5`}
                                    />
                                    <p className="mt-2 text-xs text-slate-500">Εδώ ένας πλήρης κωδικός, π.χ. DA755D, σημαίνει μόνο τον εαυτό του. Ctrl+Enter για εκτύπωση.</p>
                                </>
                            ) : queueLines.length > 0 ? (
                                <BatchQueueList
                                    lines={queueLines}
                                    onRemove={removeFromQueue}
                                    onQuantity={setQueueQuantity}
                                    onEditLabel={setEditingLabelKey}
                                    isEdited={hasLabelOverrides}
                                />
                            ) : (
                                <EmptyState icon={Tag} title="Η ουρά είναι άδεια" hint="Γράψτε έναν κωδικό παραπάνω, σαρώστε ή ανεβάστε PDF." variant="plain" size="compact" />
                            )}
                        </section>
                    </div>

                    {/* Right: what will come out of the printer, with the button that prints it */}
                    <section aria-labelledby="label-result-title" className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white lg:sticky lg:top-0 lg:max-h-[calc(100dvh-3rem)]">
                        <div className="flex shrink-0 items-baseline justify-between gap-3 border-b border-slate-200 px-4 py-3">
                            <h2 id="label-result-title" className="text-base font-semibold text-slate-900">Προεπισκόπηση</h2>
                            {readyLineCount > 0 && (
                                <p className="text-sm tabular-nums text-slate-500">
                                    {formatCount(readyLineCount, 'παραλλαγή', 'παραλλαγές')} · {formatLabel}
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

                        <div className="custom-scrollbar min-h-0 overflow-y-auto p-4">
                            <h3 className="mb-3 text-sm font-semibold text-slate-900">Ρυθμίσεις ετικέτας</h3>
                            <LabelPrintSettingsPanel
                                layout="stack"
                                format={labelFormat}
                                showPrice={showPrice}
                                priceTier={priceTier}
                                onFormatChange={setLabelFormat}
                                onShowPriceChange={setShowPrice}
                                onPriceTierChange={setPriceTier}
                                codifiedPrice={codifiedPrice}
                                onCodifiedPriceChange={setCodifiedPrice}
                            />
                        </div>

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
                            <SearchField skuAware value={catalogSearch} onChange={setCatalogSearch} label="Αναζήτηση SKU ή περιγραφής" placeholder="π.χ. DA050 ή βραχιόλι…" />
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
                                                    ? <ProductPhoto sku={product.sku} corner src={product.image_url} alt={product.sku} className="h-full w-full object-cover" loading="lazy" decoding="async" />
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
