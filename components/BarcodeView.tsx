import type { PricingSettings } from '../utils/pricingRules';
import type { GlobalSettings } from '../types';
import React, { useEffect, useState, useMemo } from 'react';
import { Product, ProductVariant } from '../types';
import { INITIAL_SETTINGS } from '../constants';
import { transliterateForBarcode } from '../utils/pricingEngine';
import { retailBitmap } from '../features/printing/thermal';
import { readRetailRoll, type RetailRoll } from '../features/printing/retailRolls';
import { getSizingInfo } from '../utils/sizing';
import {
    getStandardLabelPriceMaxWidthMm,
    getStandardLabelSkuLetterSpacingEm,
    fitStandardLabelPriceFontMm,
    STANDARD_LABEL_SEPARATOR_FONT_RATIO,
    STANDARD_LABEL_SIZE_FONT_RATIO,
} from '../utils/standardLabelLayout';
import {
    buildLabelText,
    composeStandardLabelPriceLine,
    formatStandardLabelSize,
    LabelTextOverrides,
} from '../features/printing/labelText';
import { buildLabelQrSvgDataUrl } from '../features/printing/qrCodeImage';

interface Props {
    settings?: PricingSettings & Pick<GlobalSettings, 'retail_label_roll'>;
    product: Product;
    variant?: ProductVariant;
    width: number;
    height: number;
    format?: 'standard' | 'simple' | 'retail';
    size?: string;
    showPrice?: boolean;
    priceTier?: 'wholesale' | 'retail';
    codifiedPrice?: boolean;
    labelOverrides?: LabelTextOverrides;
}

function RetailPreview({ label, roll }: { label: ReturnType<typeof buildLabelText>; roll: RetailRoll }) {
    const url = useMemo(() => {
        if (!label.sourceSku || typeof document === 'undefined') return '';
        try { return retailBitmap(label, roll, true).toDataURL(); }
        catch { return ''; }
    }, [label, roll]);
    const description = `QR ${label.sourceSku} · ${label.displaySku} · ${label.price || 'ILIOS KOSMIMA'}`;
    if (typeof document === 'undefined') return <span role="img" aria-label={description} />;
    return url
        ? <img data-retail-print-sku={label.sourceSku} src={url} alt={description} style={{ width: '100%', height: '100%', objectFit: roll === 2 ? 'contain' : undefined, objectPosition: 'left', imageRendering: 'pixelated' }} />
        : <span data-retail-print-sku={label.sourceSku} role="alert">Ελέγξτε τον κωδικό και το μήκος της ετικέτας.</span>;
}

const BarcodeView: React.FC<Props> = ({
    settings,
    product,
    variant,
    width,
    height,
    format = 'standard',
    size,
    showPrice: showPriceProp,
    priceTier: priceTierProp,
    codifiedPrice = false,
    labelOverrides,
}) => {
    const [qrDataUrl, setQrDataUrl] = useState<string>('');

    const activeWidth = width > 0
        ? width
        : (format === 'retail' ? INITIAL_SETTINGS.retail_barcode_width_mm : INITIAL_SETTINGS.barcode_width_mm);
    const activeHeight = height > 0
        ? height
        : (format === 'retail' ? INITIAL_SETTINGS.retail_barcode_height_mm : INITIAL_SETTINGS.barcode_height_mm);

    const showPrice = showPriceProp ?? format !== 'retail';
    const priceTier = priceTierProp ?? 'wholesale';
    const labelText = useMemo(() => buildLabelText({
        settings,        product,
        variant,
        format,
        size,
        showPrice,
        priceTier,
        codifiedPrice,
        overrides: labelOverrides,
    }), [product, variant, format, size, showPrice, priceTier, codifiedPrice, labelOverrides, settings]);

    useEffect(() => {
        if (format === 'retail') return;
        let cancelled = false;
        if (labelText.sourceSku) {
            const valueToEncode = transliterateForBarcode(labelText.sourceSku);

            // Vector modules remain sharp when an older printer rasterizes the label.
            buildLabelQrSvgDataUrl(valueToEncode)
            .then(url => {
                if (!cancelled) setQrDataUrl(url);
            })
            .catch(err => {
                console.error("QR Code generation failed:", err);
            });
        } else {
            setQrDataUrl('');
        }
        return () => { cancelled = true; };
    }, [labelText.sourceSku, format]);

    // FONT CALCULATIONS (in mm)
    // Sku font size slightly increased from 0.15/0.14/3.8 to 0.16/0.15/4.0
    const skuFontSize = Math.min(activeHeight * 0.16, activeWidth * 0.15, 4.0);
    const brandFontSize = Math.min(activeHeight * 0.11, activeWidth * 0.16, 2.4);
    // Stone font size slightly increased from 0.10/0.13/2.2 to 0.13/0.15/2.5
    const stoneFontSize = Math.min(activeHeight * 0.13, activeWidth * 0.15, 2.5);
    const standardSkuLetterSpacing = useMemo(() => getStandardLabelSkuLetterSpacingEm(
        labelText.displaySku,
        activeWidth,
        skuFontSize,
    ), [labelText.displaySku, activeWidth, skuFontSize]);
    
    // Keep label rendering aligned with the app-wide sizing rules.
    const sizingInfo = useMemo(() => getSizingInfo(product), [product]);
    const standardFormattedSize = useMemo(() => formatStandardLabelSize(
        labelText.size,
        sizingInfo?.type,
    ), [labelText.size, sizingInfo]);
    const standardPriceLine = useMemo(() => composeStandardLabelPriceLine(
        labelText.price,
        labelText.size,
        sizingInfo?.type,
    ), [labelText.price, labelText.size, sizingInfo]);
    const standardPriceFontSize = useMemo(() => fitStandardLabelPriceFontMm(
        labelText.price,
        standardFormattedSize,
        getStandardLabelPriceMaxWidthMm(activeWidth),
        activeHeight,
    ), [labelText.price, standardFormattedSize, activeWidth, activeHeight]);
    
    const containerStyle: React.CSSProperties = {
        width: `${activeWidth}mm`,
        height: `${activeHeight}mm`,
        boxSizing: 'border-box',
        backgroundColor: 'white',
        color: 'black',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'space-between',
        overflow: 'hidden',
        position: 'relative',
        pageBreakAfter: 'always',
        fontFamily: "'Inter', sans-serif"
    };

    if (format === 'simple') {
        return (
            <div className="label-container" style={{ ...containerStyle, padding: '1mm' }}>
                <div className="w-full text-center leading-none mb-0.5">
                    <span className="font-black block uppercase" style={{ fontSize: `${skuFontSize}mm` }}>
                        {labelText.displaySku}
                    </span>
                </div>
                <div className="flex-1 w-full flex items-center justify-center overflow-hidden min-h-0 py-0.5">
                    {qrDataUrl && <img src={qrDataUrl} style={{ height: '100%', width: 'auto', display: 'block', imageRendering: 'pixelated' }} alt="QR" />}
                </div>
            </div>
        );
    }

    if (format === 'retail') {
        return (
            <div className="label-container" style={containerStyle}>
                <RetailPreview label={labelText} roll={readRetailRoll(settings?.retail_label_roll)} />
            </div>
        );
    }

    // Standard Wholesale Format
    return (
        <div className="label-container" style={{ ...containerStyle, padding: '0.6mm 0.8mm' }}>
            <div className="w-full text-center leading-none">
                <span
                    data-label-sku="wholesale"
                    className="font-black block uppercase text-black whitespace-nowrap overflow-hidden"
                    style={{ fontSize: `${skuFontSize}mm`, letterSpacing: `${standardSkuLetterSpacing}em` }}
                >
                    {labelText.displaySku}
                </span>
            </div>
            <div className="flex-1 w-full flex items-center justify-center overflow-hidden min-h-0 py-0.5">
                {qrDataUrl && <img src={qrDataUrl} style={{ height: '100%', maxWidth: '100%', objectFit: 'contain', display: 'block', imageRendering: 'pixelated' }} alt="QR" />}
            </div>
            <div className="w-full text-center leading-[1.1] mb-0.5">
                {labelText.stone && (
                    <span className="font-bold text-black block truncate leading-none" style={{ fontSize: `${stoneFontSize}mm` }}>
                        {labelText.stone}
                    </span>
                )}
            </div>
            <div
                className="w-full grid items-center border-t border-black pt-0.5 leading-none"
                style={{ gridTemplateColumns: 'auto minmax(0, 1fr) auto', columnGap: '0.6mm' }}
            >
                 <span className="font-black tracking-widest text-black uppercase text-left whitespace-nowrap" style={{ fontSize: `${brandFontSize * 0.85}mm` }}>
                    {labelText.brand}
                </span>
                <span
                    data-label-price-line="wholesale"
                    aria-label={standardPriceLine}
                    className="font-black text-black text-center min-w-0 overflow-hidden whitespace-nowrap flex items-baseline justify-center"
                    style={{ fontSize: `${standardPriceFontSize}mm` }}
                >
                    {labelText.price && <span>{labelText.price}</span>}
                    {labelText.price && standardFormattedSize && (
                        <span
                            aria-hidden="true"
                            style={{
                                fontSize: `${STANDARD_LABEL_SEPARATOR_FONT_RATIO}em`,
                                marginLeft: '0.35mm',
                                marginRight: '0.35mm',
                            }}
                        >
                            /
                        </span>
                    )}
                    {standardFormattedSize && (
                        <span
                            style={{
                                fontSize: `${STANDARD_LABEL_SIZE_FONT_RATIO}em`,
                                fontStyle: 'italic',
                                fontWeight: 800,
                                letterSpacing: '-0.02em',
                                paddingRight: '0.15mm',
                            }}
                        >
                            {standardFormattedSize}
                        </span>
                    )}
                </span>
                 <span className="font-black text-black text-right whitespace-nowrap" style={{ fontSize: `${brandFontSize * 0.85}mm` }}>{labelText.metal}</span>
            </div>
        </div>
    );
};

export default BarcodeView;
