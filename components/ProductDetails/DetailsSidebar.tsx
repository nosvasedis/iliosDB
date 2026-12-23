import Spinner from '../ui/Spinner';
import { formatDecimal } from '../../utils/numberFormat';
import React from 'react';
import { Camera, ImageIcon, Trash2 } from 'lucide-react';
import { ACCEPTED_IMAGE_INPUT_TYPES } from '../../utils/imageHelpers';
import { formatCurrency } from '../../utils/pricingEngine';
import { DetailsFact, DetailsIconButton } from './detailsUi';
import ImageZoomButton from '../products/ImageZoomButton';

export interface CostComposition {
    silver: number;
    materials: number;
    labor: number;
}

const COMPOSITION_PARTS: { key: keyof CostComposition; label: string; color: string }[] = [
    { key: 'silver', label: 'Ασήμι', color: 'bg-slate-400' },
    { key: 'materials', label: 'Υλικά / Πέτρες', color: 'bg-sky-500' },
    { key: 'labor', label: 'Εργατικά', color: 'bg-amber-500' },
];

export default function DetailsSidebar({
    sku,
    imageUrl,
    isUploadingImage,
    isDeletingImage,
    onImageUpdate,
    onDeleteImage,
    composition,
    cost,
    scopeLabel,
    facts,
    onZoomImage,
}: {
    sku: string;
    imageUrl?: string | null;
    isUploadingImage: boolean;
    isDeletingImage: boolean;
    onImageUpdate: (event: React.ChangeEvent<HTMLInputElement>) => void;
    onDeleteImage: () => void;
    composition: CostComposition;
    cost: number;
    scopeLabel: string;
    facts: { label: string; value: React.ReactNode }[];
    onZoomImage?: () => void;
}) {
    const compositionTotal = COMPOSITION_PARTS.reduce((sum, part) => sum + Math.max(0, composition[part.key] || 0), 0);

    return (
        <div className="space-y-6 md:max-lg:grid md:max-lg:grid-cols-3 md:max-lg:gap-6 md:max-lg:space-y-0">
            <div>
                <label className="group relative block aspect-square cursor-pointer overflow-hidden rounded-2xl border border-slate-200 bg-white p-1">
                    {imageUrl ? (
                        <img src={imageUrl} className="h-full w-full object-contain" alt={sku} />
                    ) : (
                        <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-slate-400 transition-colors group-hover:text-slate-600">
                            <ImageIcon size={40} strokeWidth={1.5} />
                            <span className="px-4 text-center text-xs">Πατήστε για προσθήκη φωτογραφίας</span>
                        </div>
                    )}
                    {isUploadingImage && (
                        <div className="absolute inset-0 flex items-center justify-center bg-white/70">
                            <Spinner size={24} className="text-slate-500" />
                        </div>
                    )}
                    <input type="file" aria-label="Αλλαγή φωτογραφίας SKU" className="sr-only" accept={ACCEPTED_IMAGE_INPUT_TYPES} onChange={onImageUpdate} disabled={isUploadingImage} />
                    {imageUrl && onZoomImage && !isUploadingImage && (
                        <ImageZoomButton onZoom={onZoomImage} className="absolute bottom-2 right-2" />
                    )}
                </label>
                <div className="flex items-center gap-1 pt-1">
                    <label className={`inline-flex h-8 flex-1 cursor-pointer select-none items-center justify-center gap-1.5 rounded-lg text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 ${isUploadingImage ? 'pointer-events-none opacity-50' : ''}`}>
                        <Camera size={14} />
                        {isUploadingImage ? 'Μεταφόρτωση…' : imageUrl ? 'Αλλαγή φωτογραφίας' : 'Προσθήκη φωτογραφίας'}
                        <input type="file" aria-label="Μεταφόρτωση φωτογραφίας SKU" className="sr-only" accept={ACCEPTED_IMAGE_INPUT_TYPES} onChange={onImageUpdate} disabled={isUploadingImage} />
                    </label>
                    {imageUrl && (
                        <DetailsIconButton
                            icon={isDeletingImage ? Spinner : Trash2}
                            label="Διαγραφή φωτογραφίας"
                            variant="danger"
                            size="sm"
                            onClick={onDeleteImage}
                            disabled={isDeletingImage}
                            className={`h-8 w-8`}
                        />
                    )}
                </div>
            </div>

            <div>
                <h3 className="text-sm font-semibold text-slate-900">Σύνθεση κόστους</h3>
                <p className="mb-3 truncate text-xs text-slate-500" title={scopeLabel}>{scopeLabel}</p>
                <div className="flex h-2 w-full overflow-hidden rounded-full bg-slate-100">
                    {compositionTotal > 0 && COMPOSITION_PARTS.map(part => (
                        <div
                            key={part.key}
                            className={`h-full ${part.color}`}
                            style={{ width: `${(Math.max(0, composition[part.key] || 0) / compositionTotal) * 100}%` }}
                            title={part.label}
                        />
                    ))}
                </div>
                <ul className="mt-3 space-y-2">
                    {COMPOSITION_PARTS.map(part => {
                        const value = composition[part.key] || 0;
                        const share = compositionTotal > 0 ? (Math.max(0, value) / compositionTotal) * 100 : 0;
                        return (
                            <li key={part.key} className="flex items-center justify-between gap-2 text-sm">
                                <span className="flex items-center gap-2 text-slate-600">
                                    <span className={`h-2 w-2 rounded-xs ${part.color}`} /> {part.label}
                                </span>
                                <span className="flex items-baseline gap-2">
                                    <span className="w-9 text-right text-xs tabular-nums text-slate-500">{formatDecimal(share, 0)}%</span>
                                    <span className="w-17 text-right font-medium tabular-nums text-slate-900">{formatCurrency(value)}</span>
                                </span>
                            </li>
                        );
                    })}
                </ul>
                <p className="mt-2 flex items-center justify-between border-t border-slate-200 pt-2 text-sm font-semibold text-slate-900">
                    <span>Κόστος</span>
                    <span className="tabular-nums">{formatCurrency(cost)}</span>
                </p>
            </div>

            <div>
                <h3 className="mb-1 text-sm font-semibold text-slate-900">
                    Στοιχεία εγγραφής
                </h3>
                <dl className="divide-y divide-slate-100">
                    {facts.map(fact => (
                        <DetailsFact key={fact.label} label={fact.label}>{fact.value}</DetailsFact>
                    ))}
                </dl>
            </div>
        </div>
    );
}
