import React from 'react';
import { Lock } from 'lucide-react';
import type { Product } from '../../types';
import { wholesaleLock } from '../../utils/wholesaleLocks';
import { DetailsSwitch } from './detailsUi';

type SetProduct = React.Dispatch<React.SetStateAction<Product>>;

/** Marks a kept price in lists. Neutral, because a lock is a choice and not something that needs attention. */
export function WholesaleLockMark({ lock, className = '' }: { lock: ReturnType<typeof wholesaleLock>; className?: string }) {
    if (!lock) return null;
    return (
        <span
            title={lock === 'sku' ? 'Κλειδωμένος όλος ο κωδικός. Η χονδρική δεν αλλάζει μαζικά.' : 'Η χονδρική δεν αλλάζει μαζικά.'}
            className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-medium text-slate-500 ${className}`}
        >
            <Lock size={12} aria-hidden /> Κλειδωμένη
        </span>
    );
}

/** Locks the whole SKU. Lives in the heading of the prices it protects. */
export function WholesaleLockSwitch({ product, setProduct }: { product: Product; setProduct: SetProduct }) {
    return (
        <DetailsSwitch
            label="Κλείδωμα χονδρικής"
            checked={!!product.wholesale_locked}
            onChange={checked => setProduct(prev => ({ ...prev, wholesale_locked: checked }))}
        />
    );
}

/** What the lock does, shown only while something is locked. */
export function WholesaleLockNote({ product }: { product: Product }) {
    const all = !!product.wholesale_locked;
    if (!all && !product.variants?.some(v => wholesaleLock(product, v.suffix))) return null;
    return (
        <p className="mt-2.5 flex items-start gap-1.5 text-xs leading-relaxed text-slate-500">
            <Lock size={13} className="mt-0.5 shrink-0 text-slate-400" aria-hidden />
            <span>
                {all && product.variants?.length
                    ? 'Η χονδρική μένει ίδια σε όλες τις παραλλαγές, και σε όσες προσθέσετε.'
                    : all ? 'Η χονδρική μένει ίδια.' : 'Οι κλειδωμένες χονδρικές μένουν ίδιες.'}
                {' '}Το κόστος ενημερώνεται κανονικά. Για να αλλάξετε τιμή, ξεκλειδώστε την πρώτα.
            </span>
        </p>
    );
}

export function toggleVariantLock(product: Product, suffix: string): Product {
    const locked = new Set(product.wholesale_locked_suffixes);
    if (!locked.delete(suffix)) locked.add(suffix);
    return { ...product, wholesale_locked_suffixes: [...locked] };
}
