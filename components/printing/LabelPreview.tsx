import React, { useId, useMemo, useState } from 'react';
import BarcodeView from '../BarcodeView';
import { INITIAL_SETTINGS } from '../../constants';
import { buildLabelText } from '../../features/printing/labelText';
import type { PrintLabelItem } from '../../features/printing/printTypes';
import { readRetailRoll, type RetailRoll } from '../../features/printing/retailRolls';
import { thermalLabel } from '../../features/printing/thermal';
import type { GlobalSettings } from '../../types';

interface Paper {
    width: number;
    height: number;
    /** The part that is printed; the dots are clipped to it like ink that misses the label. */
    label: string;
    tail?: string;
    /** White paper around the cut label. */
    frame?: string;
    folds?: string;
    /** Where the first printed dot falls. */
    x: number;
    y: number;
}

/** The three papers in millimetres. Both retail rolls share one scale, so the smaller one also looks smaller. */
const SATO: Paper = {
    width: 31, height: 16, x: 0.5, y: 0.5,
    label: 'M3 .5h25q2.5 0 2.5 2.5v10q0 2.5-2.5 2.5H3Q.5 15.5.5 13V3Q.5.5 3 .5z',
};
const RETAIL: Record<RetailRoll, Paper> = {
    1: {
        width: 81, height: 16, x: 4.125, y: 3,
        tail: 'M4.5 3h29.5q1 0 1 1v2.7h2v3.5H2q-1 0-1-1V7.7q0-1 1-1h1.5V4q0-1 1-1z',
        label: 'M38 3h40q1 0 1 1v8q0 1-1 1H38q-1 0-1-1V4q0-1 1-1z',
        folds: 'M4 6.7h30.5M58 3v10',
    },
    2: {
        width: 81, height: 16, x: 1.75, y: 3,
        frame: 'M2 1h72q1 0 1 1v12q0 1-1 1H2q-1 0-1-1V2q0-1 1-1z',
        tail: 'M40 7h31q1 0 1 1t-1 1H40z',
        label: 'M4 3h35.7q1 0 1 1v8q0 1-1 1H4q-1 0-1-1V4q0-1 1-1z',
        folds: 'M21.75 3v10',
    },
};

type Props = Omit<PrintLabelItem, 'quantity' | 'format'> & {
    format: 'standard' | 'retail';
    settings?: GlobalSettings;
    /** Defaults to the roll chosen in the settings. */
    roll?: RetailRoll;
    className?: string;
};

/** Station availability is resolved at print time. This disclosure previews the fallback;
 * it never selects a printer, queries a station or submits a job. */
export default function LabelPreview(props: Props) {
    return props.format === 'standard' ? <StandardPreview {...props} /> : <ThermalPreview {...props} />;
}

function StandardPreview(props: Props) {
    const [expanded, setExpanded] = useState(false);
    const id = useId();
    const { settings, className, roll: _roll, ...label } = props;
    return (
        <div className={`flex min-w-0 w-full flex-col items-center ${className ?? 'max-w-64'}`}>
            <ThermalPreview {...props} />
            <button type="button" aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(open => !open)}
                className="mt-1 rounded px-2 py-1 text-xs font-medium text-slate-700 underline underline-offset-2 focus-visible:outline-2 print:hidden">
                Προεπισκόπηση μέσω browser
            </button>
            <div id={id} hidden={!expanded} data-browser-label-preview="" className="max-w-full overflow-x-auto print:hidden">
                {expanded && <BarcodeView {...label} settings={settings}
                    width={settings?.barcode_width_mm ?? INITIAL_SETTINGS.barcode_width_mm}
                    height={settings?.barcode_height_mm ?? INITIAL_SETTINGS.barcode_height_mm} />}
            </div>
        </div>
    );
}

/** The dots sent to the thermal station, on the shape of the real paper. */
function ThermalPreview({ format, settings, roll: rollProp, className, product, variant, size, showPrice, priceTier, codifiedPrice, labelOverrides }: Props) {
    const clip = useId();
    const roll = rollProp ?? readRetailRoll(settings?.retail_label_roll);
    const paper = format === 'retail' ? RETAIL[roll] : SATO;
    const { image, problem, description } = useMemo(() => {
        const text = buildLabelText({ product, variant, size, format, showPrice, priceTier, codifiedPrice, settings, overrides: labelOverrides });
        const line = format === 'retail'
            ? [text.displaySku, text.price || 'ILIOS KOSMIMA']
            : [text.displaySku, text.stone, text.brand, text.price, text.size, text.metal];
        const description = `Ετικέτα ${line.filter(Boolean).join(' · ')}`;
        if (typeof document === 'undefined') return { description };
        try {
            const { canvas } = thermalLabel({ product, variant, size, format, showPrice, priceTier, codifiedPrice, labelOverrides, quantity: 1 }, settings, roll);
            return { description, image: { url: canvas.toDataURL(), width: canvas.width / 8, height: canvas.height / 8 } };
        } catch (error) {
            return { description, problem: error instanceof Error ? error.message : 'Δεν σχεδιάστηκε η ετικέτα.' };
        }
    }, [product, variant, size, format, showPrice, priceTier, codifiedPrice, labelOverrides, settings, roll]);

    if (problem) return <p role="alert" className="text-center text-sm font-medium text-red-700">{problem}</p>;
    return (
        <svg
            viewBox={`0 0 ${paper.width} ${paper.height}`}
            role="img"
            aria-label={description}
            data-label-preview={format}
            className={`block h-auto w-full ${className ?? (format === 'retail' ? 'max-w-2xl' : 'max-w-64')}`}
        >
            <clipPath id={clip}><path d={paper.label} /></clipPath>
            {paper.frame && <path d={paper.frame} fill="#fff" stroke="#cbd5e1" strokeWidth="0.2" />}
            {paper.tail && <path d={paper.tail} fill="#fff" stroke="#94a3b8" strokeWidth="0.25" />}
            <path d={paper.label} fill="#fff" />
            {image && <image href={image.url} x={paper.x} y={paper.y} width={image.width} height={image.height} clipPath={`url(#${clip})`} />}
            <path d={paper.label} fill="none" stroke="#94a3b8" strokeWidth={format === 'retail' ? 0.25 : 0.1} />
            {paper.folds && <path d={paper.folds} fill="none" stroke="#94a3b8" strokeWidth="0.2" strokeDasharray="1 0.6" />}
        </svg>
    );
}
