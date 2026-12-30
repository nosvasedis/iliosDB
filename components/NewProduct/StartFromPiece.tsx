import ProductPhoto from '../products/ProductPhoto';
import { productTraitTest } from '../../utils/skuTraits';
import React, { useMemo, useState } from 'react';
import { ImageIcon } from 'lucide-react';
import { Product } from '../../types';
import { resolveImageUrl } from '../../lib/supabase';
import { useNewProductState } from '../../hooks/useNewProductState';
import { SearchField } from '../ui/kit';
import { Disclosure } from './wizardUi';

interface Props {
    formState: ReturnType<typeof useNewProductState>;
    products: Product[];
}

/** Fills the form from a piece that already exists. The code, photo and weight stay the new piece's own. */
export const StartFromPiece: React.FC<Props> = ({ formState, products }) => {
    const [search, setSearch] = useState('');
    const term = search.trim().toUpperCase();
    const matches = useMemo(
        () => (term.length < 2 ? [] : products
            .filter((p) => !p.is_component && (productTraitTest(term)?.(p) ?? p.sku.toUpperCase().includes(term)))
            .sort((a, b) => Number(b.sku.toUpperCase().startsWith(term)) - Number(a.sku.toUpperCase().startsWith(term)) || a.sku.localeCompare(b.sku, 'el', { numeric: true }))
            .slice(0, 6)),
        [products, term],
    );

    return (
        <Disclosure label="Μοιάζει με κάποιο που έχετε ήδη;" className="mt-2">
            <p className="mb-2 text-sm text-slate-600">Βρείτε το και θα πάρουμε από εκεί κατηγορία, υλικά, εργατικά, φινιρίσματα, παραλλαγές και συλλογές.</p>
            <SearchField skuAware label="Αναζήτηση παρόμοιου κοσμήματος" placeholder="Κωδικός, π.χ. ST088" value={search} onChange={setSearch} className="max-w-sm" />
            {matches.length > 0 && (
                <ul className="mt-2 grid grid-cols-1 gap-1 sm:grid-cols-2">
                    {matches.map((product) => {
                        const image = resolveImageUrl(product.image_url);
                        return (
                            <li key={product.sku}>
                                <button
                                    type="button"
                                    onClick={async () => { if (await formState.actions.startFromProduct(product)) setSearch(''); }}
                                    className="flex w-full items-center gap-3 rounded-xl p-2 text-left transition-colors hover:bg-slate-50"
                                >
                                    <span className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-lg bg-slate-100 text-slate-400">
                                        {image ? <ProductPhoto sku={product.sku} label={product.category} tabIndex={-1} src={image} alt="" loading="lazy" className="h-full w-full object-cover" /> : <ImageIcon size={16} aria-hidden />}
                                    </span>
                                    <span className="min-w-0">
                                        <span className="block font-mono text-sm font-semibold text-slate-900">{product.sku}</span>
                                        <span className="block truncate text-xs text-slate-500">{product.category}</span>
                                    </span>
                                </button>
                            </li>
                        );
                    })}
                </ul>
            )}
            {term.length >= 2 && matches.length === 0 && <p className="mt-2 text-sm text-slate-500">Δεν βρήκαμε τέτοιον κωδικό.</p>}
        </Disclosure>
    );
};
