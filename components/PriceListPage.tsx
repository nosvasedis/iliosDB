import { productTraitTest } from '../utils/skuTraits';
import { ThemeFilter } from './catalog/ProductClassificationFilters';
import { getProductTheme, getReligiousCollectionIds, productThemeLabel, type ProductTheme } from '../features/products/productThemes';
import ProductCategorySelection from './catalog/ProductCategorySelection';
import { getProductCollectionOptions, matchesProductCollection } from '../utils/productCollectionScopes';
import StoneCodeText from './StoneCodeText';
import { formatDecimal, formatNumber } from '../utils/numberFormat';

import React, { useState, useMemo, useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Product, Gender, Collection } from '../types';
import { ScrollText, Printer, Search, FolderKanban, Check, X, Plus, Minus } from 'lucide-react';
import { PriceListPrintData } from './PriceListPrintView';
import { useUI } from './UIProvider';
import { getVariantComponents, splitSkuComponents } from '../utils/pricingEngine';
import DesktopPageHeader from './DesktopPageHeader';
import EmptyState from './ui/EmptyState';
import { Button, Field, FilterChip, IconButton, INPUT, SearchField, SegmentedControl } from './ui/kit';

interface Props {
    products: Product[];
    collections: Collection[];
    onPrint: (data: PriceListPrintData) => void;
}

const genderOptions = [
    { label: 'Αντρικά', value: Gender.Men },
    { label: 'Γυναικεία', value: Gender.Women },
    { label: 'Unisex', value: Gender.Unisex }
];

type SidebarTab = 'filters' | 'collections' | 'manual';

// Helper to get initials (e.g. "Aegean Tales" -> "AT")
const getCollectionInitials = (name: string) => {
    return name
        .split(' ')
        .map(n => n[0])
        .join('')
        .substring(0, 2)
        .toUpperCase();
};

const pluralizeCategory = (cat: string) => {
    const map: Record<string, string> = {
        'Δαχτυλίδι': 'Δαχτυλίδια',
        'Βραχιόλι': 'Βραχιόλια',
        'Σταυρός': 'Σταυροί',
        'Μενταγιόν': 'Μενταγιόν',
        'Σκουλαρίκια': 'Σκουλαρίκια',
        'Αλυσίδα': 'Αλυσίδες',
        'Κολιέ': 'Κολιέ'
    };
    // Basic heuristic for unknown words:
    if (map[cat]) return map[cat];
    return cat;
};

// Helper to get stone chip colors
const getStoneChipStyle = (code: string) => {
    const stoneStyles: Record<string, string> = {
        // Women — Zircon family
        'LE': 'bg-slate-100 text-slate-700',
        'MP': 'bg-blue-100 text-blue-800',
        'PR': 'bg-green-100 text-green-800',
        'KO': 'bg-red-100 text-red-800',
        'MV': 'bg-purple-100 text-purple-800',
        'RZ': 'bg-pink-100 text-pink-800',
        'AK': 'bg-cyan-100 text-cyan-800',
        'CI': 'bg-yellow-100 text-yellow-800',
        'MUL': 'bg-fuchsia-100 bg-linear-to-r from-rose-100 via-yellow-100 to-sky-100 text-fuchsia-800',
        // Women — Agate family
        'PAX': 'bg-green-100 text-green-700',
        'MAX': 'bg-blue-100 text-blue-700',
        'KAX': 'bg-red-100 text-red-700',
        // Women — Copper family
        'CO': 'bg-teal-100 text-teal-800',
        'PCO': 'bg-emerald-100 text-emerald-800',
        'MCO': 'bg-purple-100 text-purple-700',
        // Women — Triplets
        'TPR': 'bg-emerald-100 text-emerald-700',
        'TKO': 'bg-red-100 text-red-700',
        'TMP': 'bg-indigo-100 text-indigo-700',
        // Women — Other
        'AI': 'bg-zinc-100 text-zinc-700',
        'AP': 'bg-teal-100 text-teal-700',
        'AM': 'bg-teal-100 text-teal-800',
        'AZM': 'bg-teal-100 text-teal-800',
        'LR': 'bg-blue-100 text-blue-700',
        'LA': 'bg-blue-200 text-blue-900',
        'FI': 'bg-amber-100 text-amber-700',
        'SB': 'bg-sky-100 text-sky-700',
        'XAL': 'bg-blue-50 text-blue-600',
        // Men
        'KR': 'bg-orange-100 text-orange-800',
        'AX': 'bg-green-100 text-green-700',
        'TG': 'bg-amber-100 text-amber-800',
        'QN': 'bg-zinc-100 text-zinc-800',
        'TY': 'bg-teal-100 text-teal-800',
        'IA': 'bg-rose-100 text-rose-800',
        'BSU': 'bg-zinc-100 text-zinc-700',
        'GSU': 'bg-green-100 text-green-700',
        'RSU': 'bg-red-100 text-red-700',
        'MA': 'bg-emerald-100 text-emerald-800',
        'OP': 'bg-stone-100 text-stone-600',
        'NF': 'bg-green-100 text-green-800',
        'SD': 'bg-indigo-100 text-indigo-900',
    };
    return stoneStyles[code] || 'bg-slate-50 text-slate-600';
};

// Helper to get finish code color
const getFinishChipStyle = (code: string) => {
    const finishStyles: Record<string, string> = {
        '': 'bg-slate-100 text-slate-700',  // Λουστρέ (Lustre) - gray/slate
        'P': 'bg-slate-200 text-slate-800',  // Πατίνα (Patina) - darker slate/gray
        'X': 'bg-amber-100 text-amber-800',  // Επίχρυσο (Gold) - amber/yellow
        'D': 'bg-orange-100 text-orange-800', // Δίχρωμο (Two-tone) - orange
        'H': 'bg-cyan-100 text-cyan-800',    // Επιπλατινωμένο (Platinum) - cyan/light blue
    };
    return finishStyles[code] || 'bg-slate-50 text-slate-600';
};

// Parse suffix into finish and stone parts
const parseSuffixForDisplay = (suffix: string, gender?: Gender) => {
    if (!suffix || suffix === '') return { parts: [], basePrice: true };
    
    const { finish, stone } = getVariantComponents(suffix, gender);
    const parts: Array<{ code: string; type: 'finish' | 'stone'; style: string }> = [];
    
    if (finish.code && finish.code !== '') {
        parts.push({ code: finish.code, type: 'finish', style: getFinishChipStyle(finish.code) });
    }
    
    if (stone.code && stone.code !== '') {
        parts.push({ code: stone.code, type: 'stone', style: getStoneChipStyle(stone.code) });
    }
    
    return { parts, basePrice: false };
};

export default function PriceListPage({ products, collections, onPrint }: Props) {
    const { showToast } = useUI();
    const [activeTab, setActiveTab] = useState<SidebarTab>('filters');

    const [selectedGenders, setSelectedGenders] = useState<string[]>([Gender.Women, Gender.Men, Gender.Unisex]);
    const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
    const [selectedCollectionIds, setSelectedCollectionIds] = useState<number[]>([]);
    
    // New: Category filtering within selected collections
    const [selectedCategoriesInCollections, setSelectedCategoriesInCollections] = useState<string[]>([]);
    
    // New Toggle State
    const [excludeCollections, setExcludeCollections] = useState(false);
    const [unassignedScope, setUnassignedScope] = useState('all');
    const [themeFilter, setThemeFilter] = useState('all');
    const religiousIds = useMemo(() => getReligiousCollectionIds(collections), [collections]);
    const unassignedOptions = useMemo(() => getProductCollectionOptions(products, []).filter(option => option.id !== 'none'), [products]);
    
    const [searchTerm, setSearchTerm] = useState('');

    // MANUAL OVERRIDES STATE
    const [manualSkus, setManualSkus] = useState<string[]>([]);
    const [excludedSkus, setExcludedSkus] = useState<Set<string>>(new Set());
    const [manualInput, setManualInput] = useState('');
    const [excludeInput, setExcludeInput] = useState('');
    const [customPdfTitle, setCustomPdfTitle] = useState('');

    // Extract all unique categories
    const allCategories = useMemo(() => {
        const cats = new Set(products.filter(p => !p.is_component).map(p => p.category).filter(Boolean));
        return Array.from(cats).sort();
    }, [products]);

    // Initialize all categories as selected by default
    React.useEffect(() => {
        if (allCategories.length > 0 && selectedCategories.length === 0) {
            setSelectedCategories(allCategories);
        }
    }, [allCategories]);

    // Initialize collection categories when collections are selected
    React.useEffect(() => {
        if (selectedCollectionIds.length > 0) {
            // Get all unique categories from selected collections
            const catsInCollections = new Set<string>();
            products.forEach(p => {
                if (p.collections?.some(id => selectedCollectionIds.includes(id))) {
                    catsInCollections.add(p.category);
                }
            });
            
            // Initialize or update selected categories in collections
            setSelectedCategoriesInCollections(prev => {
                const catsArray = Array.from(catsInCollections);
                // If prev is empty or has changed, reset to all
                if (prev.length === 0 || !catsArray.every(c => prev.includes(c))) {
                    return catsArray;
                }
                // Otherwise keep previous selection but filter out non-existent ones
                return prev.filter(c => catsArray.includes(c));
            });
        }
    }, [selectedCollectionIds, products]);

    const toggleGender = (g: string) => {
        setSelectedGenders(prev => 
            prev.includes(g) ? prev.filter(x => x !== g) : [...prev, g]
        );
    };

    const toggleAllCategories = () => {
        if (selectedCategories.length === allCategories.length) {
            setSelectedCategories([]);
        } else {
            setSelectedCategories(allCategories);
        }
    };

    const toggleCollection = (id: number) => {
        setSelectedCollectionIds(prev => 
            prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
        );
    };

    const toggleAllCategoriesInCollections = () => {
        if (selectedCollectionIds.length === 0) return;
        
        const catsInCollections = new Set<string>();
        products.forEach(p => {
            if (p.collections?.some(id => selectedCollectionIds.includes(id))) {
                catsInCollections.add(p.category);
            }
        });
        
        const catsArray = Array.from(catsInCollections);
        if (selectedCategoriesInCollections.length === catsArray.length) {
            setSelectedCategoriesInCollections([]);
        } else {
            setSelectedCategoriesInCollections(catsArray);
        }
    };

    const handleAddManualSku = () => {
        if (!manualInput.trim()) return;
        const upper = manualInput.trim().toUpperCase();
        
        // Only consider non-component products for manual addition
        const existingSkus = new Set(products.filter(p => !p.is_component).map(p => p.sku));

        // Robust Range expansion support: [PREFIX][NUMBER][SUFFIX] - [PREFIX][NUMBER][SUFFIX]
        const rangeRegex = /^([A-Z-]*)([0-9]+)([A-Z]*)-([A-Z-]*)([0-9]+)([A-Z]*)$/i;
        const match = upper.match(rangeRegex);

        if (match) {
            const [, prefix1, num1Str, suffix1, prefix2, num2Str, suffix2] = match;
            
            // Validation: Prefixes and Suffixes must match
            if (prefix1 === prefix2 && suffix1 === suffix2) {
                const start = parseInt(num1Str, 10);
                const end = parseInt(num2Str, 10);
                if (!isNaN(start) && !isNaN(end) && end >= start && (end - start) < 500) {
                    const found: string[] = [];
                    const padding = num1Str.length;
                    for (let i = start; i <= end; i++) {
                        const sku = `${prefix1}${i.toString().padStart(padding, '0')}${suffix1}`;
                        if (existingSkus.has(sku)) {
                            found.push(sku);
                        }
                    }

                    if (found.length === 0) {
                        showToast('Δεν βρέθηκαν κωδικοί σε αυτό το εύρος.', 'error');
                        return;
                    }

                    setManualSkus(prev => Array.from(new Set([...prev, ...found])));
                    setManualInput('');
                    showToast(`Προστέθηκαν ${formatNumber(found.length)} κωδικοί.`, 'success');
                    return;
                }
            }
        }

        if (existingSkus.has(upper)) {
            setManualSkus(prev => Array.from(new Set([...prev, upper])));
            setManualInput('');
            showToast(`Ο κωδικός ${upper} προστέθηκε.`, 'success');
        } else {
            showToast(`Ο κωδικός ${upper} δεν βρέθηκε ή είναι εξάρτημα.`, 'error');
        }
    };

    const handleExcludeManualSku = () => {
        if (!excludeInput.trim()) return;
        const upper = excludeInput.trim().toUpperCase();
        
        const existingSkus = new Set(products.filter(p => !p.is_component).map(p => p.sku));

        // Range Logic
        const rangeRegex = /^([A-Z-]*)([0-9]+)([A-Z]*)-([A-Z-]*)([0-9]+)([A-Z]*)$/i;
        const match = upper.match(rangeRegex);

        if (match) {
            const [, prefix1, num1Str, suffix1, prefix2, num2Str, suffix2] = match;
            
            if (prefix1 === prefix2 && suffix1 === suffix2) {
                const start = parseInt(num1Str, 10);
                const end = parseInt(num2Str, 10);
                if (!isNaN(start) && !isNaN(end) && end >= start && (end - start) < 500) {
                    const found: string[] = [];
                    const padding = num1Str.length;
                    for (let i = start; i <= end; i++) {
                        const sku = `${prefix1}${i.toString().padStart(padding, '0')}${suffix1}`;
                        if (existingSkus.has(sku)) {
                            found.push(sku);
                        }
                    }

                    if (found.length === 0) {
                        showToast('Δεν βρέθηκαν κωδικοί για εξαίρεση σε αυτό το εύρος.', 'error');
                        return;
                    }

                    setExcludedSkus(prev => {
                        const next = new Set(prev);
                        found.forEach(s => next.add(s));
                        return next;
                    });
                    setExcludeInput('');
                    showToast(`Εξαιρέθηκαν ${formatNumber(found.length)} κωδικοί.`, 'success');
                    return;
                }
            }
        }

        if (existingSkus.has(upper)) {
            setExcludedSkus(prev => {
                const next = new Set(prev);
                next.add(upper);
                return next;
            });
            setExcludeInput('');
            showToast(`Ο κωδικός ${upper} εξαιρέθηκε.`, 'success');
        } else {
            showToast(`Ο κωδικός ${upper} δεν βρέθηκε.`, 'error');
        }
    };

    const toggleExclusion = (sku: string) => {
        setExcludedSkus(prev => {
            const next = new Set(prev);
            if (next.has(sku)) next.delete(sku);
            else next.add(sku);
            return next;
        });
    };

    const filteredItems = useMemo(() => {
        const productMap = new Map<string, { 
            skuBase: string, 
            category: string, 
            variantMap: Record<string, number>,
            isManual: boolean,
            collectionTag?: string
        }>();
        
        // Map collection IDs to Initials if multiple collections are selected
        const multiCollectionMode = selectedCollectionIds.length > 1;
        const collectionInitialsMap = new Map<number, string>();
        if (multiCollectionMode) {
            collections.forEach(c => {
                if (selectedCollectionIds.includes(c.id)) {
                    collectionInitialsMap.set(c.id, getCollectionInitials(c.name));
                }
            });
        }

        const hasTraits = productTraitTest(searchTerm);
        products.forEach(p => {
            // Strictly exclude components
            if (p.is_component) return;

            const isManuallyInList = manualSkus.includes(p.sku);
            const isExcluded = excludedSkus.has(p.sku);
            
            let shouldInclude = false;
            let tag: string | undefined = undefined;

            // Exclusion takes precedence
            if (isExcluded) {
                shouldInclude = false;
            } else if (isManuallyInList) {
                shouldInclude = true;
            } else {
                // Modified Logic: Check if product is in ANY of the selected collections
                if (selectedCollectionIds.length > 0) {
                    // Check if it belongs to one of the selected collections
                    const matchedCollectionId = p.collections?.find(id => selectedCollectionIds.includes(id));
                    if (matchedCollectionId) {
                        shouldInclude = true;
                        // If multiple collections selected, assign the tag
                        if (multiCollectionMode) {
                            tag = collectionInitialsMap.get(matchedCollectionId);
                        }
                        
                        // NEW: Also check if product's category is selected in collection filters
                        if (!selectedCategoriesInCollections.includes(p.category)) {
                            shouldInclude = false;
                        }
                    }
                } else {
                    // Fallback to standard filters if no collection is selected
                    shouldInclude = selectedGenders.includes(p.gender) && selectedCategories.includes(p.category) && matchesProductCollection(p, unassignedScope);
                }

                if (themeFilter !== 'all' && getProductTheme(p, religiousIds) !== themeFilter) shouldInclude = false;

                // EXCLUDE COLLECTIONS LOGIC
                // Only applies if NOT manually added
                if (shouldInclude && excludeCollections && p.collections && p.collections.length > 0) {
                    shouldInclude = false;
                }
            }

            if (searchTerm && !(hasTraits ? hasTraits(p) : p.sku.includes(searchTerm.toUpperCase()))) {
                shouldInclude = false;
            }

            if (shouldInclude) {
                const variantMap: Record<string, number> = {};
                let hasValidPrice = false;

                if (p.variants && p.variants.length > 0) {
                    p.variants.forEach(v => {
                        const price = v.selling_price ?? p.selling_price ?? 0;
                        // Include all variants in the map
                        variantMap[v.suffix] = price;
                        // Mark as valid if at least one variant has a non-negative price
                        if (price >= 0) {
                            hasValidPrice = true;
                        }
                    });
                } else {
                    const price = p.selling_price ?? 0;
                    variantMap[''] = price;
                    if (price >= 0) {
                        hasValidPrice = true;
                    }
                }

                // Allow manual items even if price is 0 or invalid
                if (hasValidPrice || isManuallyInList) {
                    productMap.set(p.sku, {
                        skuBase: p.sku,
                        category: p.category,
                        variantMap,
                        isManual: isManuallyInList,
                        collectionTag: tag
                    });
                }
            }
        });

        return Array.from(productMap.values()).map(item => {
            // Group variants by price to reduce row count
            const priceMap = new Map<number, string[]>();
            Object.entries(item.variantMap).forEach(([suffix, price]) => {
                const existing = priceMap.get(price) || [];
                existing.push(suffix);
                priceMap.set(price, existing);
            });

            const priceGroups = Array.from(priceMap.entries()).map(([price, suffixes]) => ({
                suffixes,
                price
            })).sort((a, b) => {
                // Sort by suffix priority: '' (Lustre) first, then P, D, X, H, then stone codes
                const getPriority = (s: string) => {
                    if (s === '') return 0;
                    if (s === 'P') return 1;
                    if (s === 'D') return 2;
                    if (s === 'X') return 3;
                    if (s === 'H') return 4;
                    return 5; // Stone codes and other variants
                };
                // Get the minimum priority from all suffixes in the group
                const minPriorityA = Math.min(...a.suffixes.map(getPriority));
                const minPriorityB = Math.min(...b.suffixes.map(getPriority));
                if (minPriorityA !== minPriorityB) return minPriorityA - minPriorityB;
                return a.price - b.price;
            });

            return {
                skuBase: item.skuBase,
                category: item.category,
                isManual: item.isManual,
                collectionTag: item.collectionTag,
                priceGroups
            };
        }).sort((a, b) => a.skuBase.localeCompare(b.skuBase, undefined, { numeric: true }));

    }, [products, selectedGenders, selectedCategories, searchTerm, selectedCollectionIds, manualSkus, excludedSkus, collections, excludeCollections, selectedCategoriesInCollections, unassignedScope, themeFilter, religiousIds]);

    const listParentRef = useRef<HTMLDivElement>(null);
    const rowCount = Math.ceil(filteredItems.length / 3) || 0;
    const rowVirtualizer = useVirtualizer({
        count: rowCount,
        getScrollElement: () => listParentRef.current,
        estimateSize: () => 116,
        overscan: 5
    });

    const handlePrint = () => {
        const dateStr = new Date().toLocaleDateString('el-GR');
        let title = '';
        let subtitle = `${formatNumber(filteredItems.length)} Κωδικοί`;
        let collectionNames: string | undefined = undefined;
        let filtersInfo: string | undefined = unassignedScope === 'all' || selectedCollectionIds.length ? undefined : getProductCollectionOptions(products, []).find(option => option.id === unassignedScope)?.name;

        if (selectedCollectionIds.length > 0) {
            // Join all selected collection names for the main title
            title = collections
                .filter(c => selectedCollectionIds.includes(c.id))
                .map(c => c.name)
                .join(', ');
            
            // Add category info if not all categories are selected
            if (selectedCategoriesInCollections.length > 0) {
                const catsInCollections = new Set<string>();
                products.forEach(p => {
                    if (p.collections?.some(id => selectedCollectionIds.includes(id))) {
                        catsInCollections.add(p.category);
                    }
                });
                
                if (selectedCategoriesInCollections.length < catsInCollections.size) {
                    const formattedCats = selectedCategoriesInCollections.map(c => pluralizeCategory(c));
                    if (formattedCats.length <= 3) {
                        title += ` - ${formattedCats.join(' & ')}`;
                    } else {
                        title += ` - ${formattedCats.slice(0, 2).join(', ')} & ${formatNumber(formattedCats.length - 2)} ακόμα`;
                    }
                }
            }
            
            // Explicitly undefined so the View does not render the secondary subtitle line
            collectionNames = undefined; 
        } else {
            // Gender Logic
            const isAllGenders = selectedGenders.length === 3 || selectedGenders.length === 0;
            let genderPrefix = '';
            
            if (!isAllGenders) {
                const labels: string[] = [];
                if (selectedGenders.includes(Gender.Men)) labels.push('Αντρικά');
                if (selectedGenders.includes(Gender.Women)) labels.push('Γυναικεία');
                if (selectedGenders.includes(Gender.Unisex)) labels.push('Unisex');
                
                if (labels.length === 2) genderPrefix = labels.join(' & ');
                else genderPrefix = labels[0];
            }

            // Category Logic
            let catStr = '';
            const areAllCats = selectedCategories.length === allCategories.length && allCategories.length > 0;
            
            if (areAllCats) {
                catStr = genderPrefix ? `${genderPrefix} Είδη` : 'Πλήρης Κατάλογος';
            } else if (selectedCategories.length > 0) {
                const formattedCats = selectedCategories.map(c => pluralizeCategory(c));
                let catsList = '';
                
                if (formattedCats.length <= 3) {
                    catsList = formattedCats.join(' & ');
                } else {
                    catsList = `${formattedCats.slice(0, 2).join(', ')} & ${formatNumber(formattedCats.length - 2)} ακόμα`;
                }

                catStr = genderPrefix ? `${genderPrefix} ${catsList}` : catsList;
            } else {
                catStr = 'Επιλεγμένα Είδη';
            }

            title = catStr;
            if (excludeCollections && unassignedScope === 'all') filtersInfo = 'ΕΚΤΟΣ ΣΥΛΛΟΓΩΝ';
            if (unassignedScope !== 'all' && filtersInfo) title = filtersInfo;
        }
        
        if (themeFilter !== 'all') filtersInfo = [filtersInfo, `Θέμα: ${productThemeLabel(themeFilter as ProductTheme)}`].filter(Boolean).join(' · ');
        const finalTitle = customPdfTitle.trim() || title;

        onPrint({
            title: finalTitle,
            subtitle,
            collectionNames,
            filtersInfo,
            items: filteredItems,
            date: dateStr
        });
    };

    const catsInCollections = new Set<string>();
    if (selectedCollectionIds.length > 0) {
        products.forEach(p => {
            if (p.collections?.some(id => selectedCollectionIds.includes(id))) catsInCollections.add(p.category);
        });
    }
    const manualChoices = manualSkus.length + excludedSkus.size;
    const sectionTitle = 'text-sm font-semibold text-slate-900';

    return (
        <div className="flex flex-col gap-5 lg:h-[calc(100dvh-4rem)]">
            <DesktopPageHeader
                icon={ScrollText}
                title="Τιμοκατάλογος"
                tail={(
                    <p className="text-sm tabular-nums text-slate-500">
                        {formatNumber(products.filter(p => !p.is_component).length)} προϊόντα στο μητρώο
                    </p>
                )}
            />

            <div className="grid min-h-0 flex-1 grid-cols-1 gap-5 lg:grid-cols-[18rem_minmax(0,1fr)] xl:grid-cols-[21rem_minmax(0,1fr)]">
                {/* Selection */}
                <section aria-label="Επιλογή προϊόντων" className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white">
                    <div className="shrink-0 space-y-3 border-b border-slate-200 p-4">
                        <SegmentedControl<SidebarTab>
                            size="sm"
                            label="Τρόπος επιλογής"
                            value={activeTab}
                            onChange={setActiveTab}
                            className="flex! *:flex-1"
                            options={[
                                { value: 'filters', label: 'Φίλτρα' },
                                { value: 'collections', label: 'Συλλογές', count: selectedCollectionIds.length || undefined },
                                { value: 'manual', label: 'Κωδικοί', count: manualChoices || undefined },
                            ]}
                        />
                        <ThemeFilter value={themeFilter} onChange={setThemeFilter} />
                    </div>

                    <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto p-4">
                        {activeTab === 'filters' && (
                            <>
                                {selectedCollectionIds.length > 0 && (
                                    <p className="mb-4 rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
                                        Έχετε επιλέξει συλλογές. Χρησιμοποιήστε την καρτέλα «Συλλογές» για φίλτρα.
                                    </p>
                                )}
                                <div className={`space-y-5 ${selectedCollectionIds.length > 0 ? 'pointer-events-none opacity-40' : ''}`}>
                                    <div>
                                        <h2 className={`${sectionTitle} mb-2`}>Φύλο</h2>
                                        <div className="flex flex-wrap gap-1.5">
                                            {genderOptions.map(opt => (
                                                <FilterChip key={opt.value} active={selectedGenders.includes(opt.value)} onClick={() => toggleGender(opt.value)}>
                                                    {opt.label}
                                                </FilterChip>
                                            ))}
                                        </div>
                                    </div>

                                    <div>
                                        <div className="mb-1 flex items-center justify-between">
                                            <h2 className={sectionTitle}>Κατηγορίες</h2>
                                            <Button size="sm" variant="quiet" onClick={toggleAllCategories} className="-mr-2">
                                                {selectedCategories.length === allCategories.length ? 'Αποεπιλογή όλων' : 'Επιλογή όλων'}
                                            </Button>
                                        </div>
                                        <ProductCategorySelection available={allCategories} selected={selectedCategories} onChange={setSelectedCategories} />
                                    </div>

                                    {unassignedOptions.length > 0 && (
                                        <Field label="Χωρίς συλλογή · Αναλυτική επιλογή">
                                            <select aria-label="Χωρίς συλλογή · Αναλυτική επιλογή" className={INPUT} value={unassignedScope} onChange={event => setUnassignedScope(event.target.value)}>
                                                <option value="all">Όλα τα προϊόντα</option>
                                                <option value="none">Χωρίς συλλογή — όλα</option>
                                                {unassignedOptions.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
                                            </select>
                                        </Field>
                                    )}

                                    <label className="flex cursor-pointer items-start gap-2.5 border-t border-slate-100 pt-4">
                                        <input type="checkbox" checked={excludeCollections} onChange={() => setExcludeCollections(!excludeCollections)} className="mt-0.5 h-4 w-4 shrink-0 accent-ink" />
                                        <span>
                                            <span className="block text-sm font-medium text-slate-900">Εξαίρεση συλλογών</span>
                                            <span className="mt-0.5 block text-xs text-slate-500">Απόκρυψη κωδικών που ανήκουν σε οποιαδήποτε συλλογή.</span>
                                        </span>
                                    </label>
                                </div>
                            </>
                        )}

                        {activeTab === 'collections' && (
                            <div>
                                <div className="mb-1 flex min-h-8 items-center justify-between">
                                    <h2 className={sectionTitle}>Επιλογή συλλογών</h2>
                                    {selectedCollectionIds.length > 0 && (
                                        <Button size="sm" variant="quiet" onClick={() => setSelectedCollectionIds([])} className="-mr-2">Καθαρισμός</Button>
                                    )}
                                </div>
                                {collections.length > 0 ? (
                                    <div className="space-y-0.5">
                                        {collections.map(c => {
                                            const isSelected = selectedCollectionIds.includes(c.id);
                                            return (
                                                <button
                                                    key={c.id}
                                                    type="button"
                                                    aria-pressed={isSelected}
                                                    onClick={() => toggleCollection(c.id)}
                                                    className={`flex min-h-9 w-full items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-left text-sm transition-colors ${isSelected ? 'bg-laurel-50 font-semibold text-slate-900' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'}`}
                                                >
                                                    <span className="min-w-0">{c.name}</span>
                                                    {isSelected && <Check size={16} className="shrink-0 text-laurel-600" aria-hidden />}
                                                </button>
                                            );
                                        })}
                                    </div>
                                ) : (
                                    <EmptyState icon={FolderKanban} title="Δεν υπάρχουν συλλογές." variant="plain" size="compact" />
                                )}

                                {selectedCollectionIds.length > 0 && (
                                    <div className="mt-4 border-t border-slate-200 pt-4">
                                        <div className="mb-1 flex items-center justify-between gap-2">
                                            <h2 className={sectionTitle}>Κατηγορίες <span className="font-medium tabular-nums text-slate-500">{formatNumber(selectedCategoriesInCollections.length)}</span></h2>
                                            <Button size="sm" variant="quiet" onClick={toggleAllCategoriesInCollections} className="-mr-2">
                                                {selectedCategoriesInCollections.length === catsInCollections.size ? 'Αποεπιλογή όλων' : 'Επιλογή όλων'}
                                            </Button>
                                        </div>
                                        <ProductCategorySelection available={Array.from(catsInCollections).sort()} selected={selectedCategoriesInCollections} onChange={setSelectedCategoriesInCollections} />
                                        {selectedCategoriesInCollections.length === 0 && (
                                            <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2.5 text-xs font-medium text-amber-900">
                                                Καμία κατηγορία δεν είναι επιλεγμένη. Επιλέξτε τουλάχιστον μία για εμφάνιση προϊόντων.
                                            </p>
                                        )}
                                    </div>
                                )}
                            </div>
                        )}

                        {activeTab === 'manual' && (
                            <div className="space-y-5">
                                <div>
                                    <h2 className={`${sectionTitle} mb-2`}>Γρήγορη προσθήκη</h2>
                                    <div className="flex gap-2">
                                        <input
                                            type="text"
                                            aria-label="Κωδικός ή εύρος για προσθήκη"
                                            value={manualInput}
                                            onChange={e => setManualInput(e.target.value)}
                                            onKeyDown={e => e.key === 'Enter' && handleAddManualSku()}
                                            placeholder="π.χ. MN050 ή MN050-MN063"
                                            className={`${INPUT} min-w-0 flex-1`}
                                        />
                                        <IconButton icon={Plus} label="Προσθήκη κωδικών" bordered onClick={handleAddManualSku} />
                                    </div>
                                    <p className="mt-1.5 text-xs text-slate-500">Οι κωδικοί που προσθέτετε παρακάμπτουν τα φίλτρα.</p>
                                </div>

                                <div>
                                    <h2 className={`${sectionTitle} mb-2`}>Αφαίρεση</h2>
                                    <div className="flex gap-2">
                                        <input
                                            type="text"
                                            aria-label="Κωδικός ή εύρος για αφαίρεση"
                                            value={excludeInput}
                                            onChange={e => setExcludeInput(e.target.value)}
                                            onKeyDown={e => e.key === 'Enter' && handleExcludeManualSku()}
                                            placeholder="π.χ. MN050 ή MN050-MN063"
                                            className={`${INPUT} min-w-0 flex-1`}
                                        />
                                        <IconButton icon={Minus} label="Αφαίρεση κωδικών" bordered danger onClick={handleExcludeManualSku} />
                                    </div>
                                    <p className="mt-1.5 text-xs text-slate-500">Βγαίνουν από τη λίστα εκτύπωσης, όχι από το μητρώο.</p>
                                </div>

                                {manualSkus.length > 0 && (
                                    <div className="border-t border-slate-100 pt-4">
                                        <div className="mb-1.5 flex items-center justify-between">
                                            <h2 className={sectionTitle}>Προστέθηκαν <span className="font-medium tabular-nums text-slate-500">{formatNumber(manualSkus.length)}</span></h2>
                                            <Button size="sm" variant="quiet" onClick={() => setManualSkus([])} className="-mr-2">Καθαρισμός προσθηκών</Button>
                                        </div>
                                        <div className="custom-scrollbar flex max-h-40 flex-wrap gap-1 overflow-y-auto">
                                            {manualSkus.map(sku => (
                                                <span key={sku} className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-xs font-semibold text-slate-700">{sku}</span>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {excludedSkus.size > 0 && (
                                    <div className="border-t border-slate-100 pt-4">
                                        <div className="mb-1.5 flex items-center justify-between">
                                            <h2 className={sectionTitle}>Αφαιρέθηκαν <span className="font-medium tabular-nums text-slate-500">{formatNumber(excludedSkus.size)}</span></h2>
                                            <Button size="sm" variant="quiet" onClick={() => setExcludedSkus(new Set())} className="-mr-2">Καθαρισμός εξαιρέσεων</Button>
                                        </div>
                                        <div className="custom-scrollbar flex max-h-40 flex-wrap gap-1 overflow-y-auto">
                                            {Array.from(excludedSkus).map(sku => (
                                                <span key={sku} className="rounded-md bg-red-50 px-1.5 py-0.5 font-mono text-xs font-semibold text-red-700 line-through">{sku}</span>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                </section>

                {/* Result: what will be printed, and the button that prints it */}
                <section aria-label="Προεπισκόπηση τιμοκαταλόγου" className="flex h-[75dvh] min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white lg:h-auto">
                    <div className="flex shrink-0 items-center justify-between gap-4 border-b border-slate-200 px-4 py-2.5">
                        <h2 className="font-display text-lg font-bold text-slate-900">
                            Προεπισκόπηση <span className="font-medium tabular-nums text-slate-500">{formatNumber(filteredItems.length)}</span>
                        </h2>
                        <SearchField skuAware value={searchTerm} onChange={setSearchTerm} label="Αναζήτηση στη λίστα" placeholder="Αναζήτηση στη λίστα…" className="w-full max-w-xs" />
                    </div>

                    <div ref={listParentRef} className="custom-scrollbar min-h-0 flex-1 overflow-y-auto">
                        {filteredItems.length > 0 ? (
                            <div style={{ height: `${rowVirtualizer.getTotalSize()}px`, position: 'relative', width: '100%' }}>
                                {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                                    const startIdx = virtualRow.index * 3;
                                    const rowItems = filteredItems.slice(startIdx, startIdx + 3);
                                    return (
                                        <div
                                            key={virtualRow.key}
                                            data-index={virtualRow.index}
                                            ref={rowVirtualizer.measureElement}
                                            className="absolute left-0 top-0 grid w-full grid-cols-1 border-b border-slate-200 md:grid-cols-3 md:divide-x md:divide-slate-200"
                                            style={{ transform: `translateY(${virtualRow.start}px)` }}
                                        >
                                            {rowItems.map((item, idx) => (
                                                <div key={startIdx + idx} className="min-w-0 px-4 pb-3 pt-2 transition-colors hover:bg-slate-50">
                                                    <div className="flex items-center gap-2">
                                                        <span className="font-mono text-sm font-semibold text-slate-900">{item.skuBase}</span>
                                                        {item.collectionTag && <span className="text-[11px] font-medium text-slate-500">{item.collectionTag}</span>}
                                                        <span className="min-w-0 flex-1 truncate text-xs text-slate-500" title={item.category}>
                                                            {item.isManual ? <span className="font-semibold text-laurel-700">Χειροκίνητο · </span> : null}{item.category}
                                                        </span>
                                                        <IconButton icon={X} label={`Αφαίρεση ${item.skuBase} από τη λίστα`} size="sm" danger onClick={() => toggleExclusion(item.skuBase)} className="-mr-2" />
                                                    </div>
                                                    <div className="mt-1 space-y-1">
                                                        {item.priceGroups.map((pg, pgIdx) => {
                                                            const hasBase = pg.suffixes.includes('');
                                                            const visibleSuffixes = pg.suffixes.filter(s => s !== '');

                                                            return (
                                                                <div key={pgIdx} className="flex items-start justify-between gap-3">
                                                                    <div className="flex min-w-0 flex-1 flex-wrap gap-1 pt-px">
                                                                        {hasBase && (
                                                                            <span className="rounded-sm bg-slate-100 px-1 text-[11px] font-semibold text-slate-700" title="Βασικός κωδικός">•</span>
                                                                        )}
                                                                        {visibleSuffixes.map((s, i) => {
                                                                            // Parse suffix to get color-coded finish and stone parts
                                                                            const { parts } = parseSuffixForDisplay(s);

                                                                            if (parts.length > 0) {
                                                                                // Display each part with its own color
                                                                                return (
                                                                                    <span key={i} className="inline-flex items-center gap-px">
                                                                                        {parts.map((part, partIdx) => (
                                                                                            <span
                                                                                                key={partIdx}
                                                                                                className={`whitespace-nowrap rounded-sm px-1 text-[11px] font-semibold ${part.style}`}
                                                                                            >
                                                                                                {part.type === 'stone' ? <StoneCodeText code={part.code} /> : part.code}
                                                                                            </span>
                                                                                        ))}
                                                                                    </span>
                                                                                );
                                                                            }

                                                                            // Fallback for unknown codes
                                                                            return (
                                                                                <span key={i} className="whitespace-nowrap rounded-sm bg-slate-50 px-1 text-[11px] font-semibold text-slate-600">
                                                                                    {s}
                                                                                </span>
                                                                            );
                                                                        })}
                                                                    </div>
                                                                    <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-900">{formatDecimal(pg.price, 2)}€</span>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    );
                                })}
                            </div>
                        ) : (
                            <EmptyState
                                icon={Search}
                                title="Η λίστα είναι κενή."
                                hint="Επιλέξτε κατηγορίες ή συλλογές αριστερά, ή προσθέστε συγκεκριμένους κωδικούς."
                                variant="plain"
                                className="h-full"
                            />
                        )}
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-3 border-t border-slate-200 bg-slate-50 px-4 py-3">
                        <label className="flex min-w-60 flex-1 items-center gap-3 text-xs font-semibold text-slate-600">
                            <span className="shrink-0">Τίτλος PDF</span>
                            <input
                                type="text"
                                value={customPdfTitle}
                                onChange={e => setCustomPdfTitle(e.target.value)}
                                placeholder="Αυτόματος, από την επιλογή"
                                className={`${INPUT} h-10 font-normal`}
                            />
                        </label>
                        <Button variant="primary" icon={Printer} onClick={handlePrint} disabled={filteredItems.length === 0}>
                            Δημιουργία PDF Καταλόγου
                        </Button>
                    </div>
                </section>
            </div>
        </div>
    );
}
