import React from 'react';
import type { Gender } from '../../types';
import { FINISH_CODES } from '../../constants';
import { getVariantComponents, type VariantDescriptionSource } from '../../utils/pricingEngine';
import { SELLER_STONE_TEXT_COLORS } from '../seller/skuColors';

/** The metals as they look on the bench. */
const METAL: Record<string, string> = {
    '': 'linear-gradient(135deg,#f4f5f5,#c3c8ca)',
    P: 'linear-gradient(135deg,#a9adae,#5d6264)',
    X: 'linear-gradient(135deg,#f0d483,#c1932f)',
    D: 'linear-gradient(135deg,#d3d7d8 50%,#d4a94a 50%)',
    H: 'linear-gradient(135deg,#e9eef2,#a7b6c2)',
};

export function describeVariant(suffix: string, gender: Gender, described?: VariantDescriptionSource) {
    const { finish, stone } = getVariantComponents(suffix, gender, described);
    return {
        metal: finish.code,
        metalName: FINISH_CODES[finish.code] ?? (finish.name || finish.code || 'Λουστρέ'),
        stone: stone.code,
        stoneName: stone.code ? stone.name || stone.code : '',
    };
}

export const variantLabel = (suffix: string, gender: Gender, described?: VariantDescriptionSource) => {
    const { metalName, stoneName } = describeVariant(suffix, gender, described);
    return stoneName ? `${metalName} · ${stoneName}` : metalName;
};

/** A setting seen from above: the metal around, the stone inside. */
export function VariantDot({ metal, stone, size = 16 }: { metal?: string; stone?: string; size?: number }) {
    return (
        <span className="grid shrink-0 place-items-center rounded-full ring-1 ring-black/10" style={{ width: size, height: size, background: metal === undefined ? undefined : METAL[metal] ?? METAL[''] }} aria-hidden>
            {stone ? <span className={`rounded-full bg-current ${SELLER_STONE_TEXT_COLORS[stone] || 'text-slate-500'}`} style={{ width: metal === undefined ? size : size * 0.58, height: metal === undefined ? size : size * 0.58 }} /> : null}
        </span>
    );
}
