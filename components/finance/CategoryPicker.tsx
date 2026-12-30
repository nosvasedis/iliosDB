import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import type { Supplier } from '../../types';
import { buildCategoryTree, categoryBreadcrumb, categoryColor, categoryIconKey, flattenTree, type FinanceCategoryNode } from '../../features/finance/categoryTree';
import { searchText } from '../../features/finance/expenseSuggestions';
import type { FinanceCategory, FinanceWorkspace } from '../../features/finance/types';
import { Button, SearchField } from '../ui/kit';
import CategoryEditorModal from './CategoryEditor';
import { CategoryGlyph } from './financeUi';

/** Finds a category by typing or by going one level at a time: Λειτουργικά, then Ρεύμα. */
export default function CategoryPicker({ workspace, parties, value, onChange, autoFocus = false }: {
  workspace: FinanceWorkspace;
  parties: Supplier[];
  value?: string;
  onChange: (id: string) => void;
  autoFocus?: boolean;
}) {
  const [search, setSearch] = useState('');
  const [insideId, setInsideId] = useState<string | null>(null);
  const [creating, setCreating] = useState<Partial<FinanceCategory> | null>(null);
  const tree = useMemo(() => buildCategoryTree(workspace.categories), [workspace.categories]);
  const flat = useMemo(() => flattenTree(tree), [tree]);
  const inside = flat.find((node) => node.category.id === insideId);
  const term = searchText(search);
  const nodes = term
    ? flat.filter((node) => searchText(categoryBreadcrumb(node.category.id, workspace.categories)).includes(term))
    : inside ? inside.children : tree;

  const tile = (node: FinanceCategoryNode, whole = false) => {
    const { category, children } = node;
    const opens = !term && !whole && children.length > 0;
    return (
      <button
        key={whole ? `${category.id}-whole` : category.id}
        type="button"
        aria-pressed={opens ? undefined : value === category.id}
        onClick={() => { if (opens) setInsideId(category.id); else onChange(category.id); }}
        className={`flex min-h-14 min-w-0 items-center gap-3 rounded-2xl border px-3 py-2 text-left transition-colors ${!opens && value === category.id ? 'border-laurel-600 bg-laurel-50 ring-1 ring-laurel-600' : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'}`}
      >
        <CategoryGlyph icon={categoryIconKey(category.id, workspace.categories)} color={categoryColor(category.id, workspace.categories)} />
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-sm font-semibold leading-snug text-slate-900">{whole ? `Γενικά ${category.name}` : category.name}</span>
          {term && category.parent_id ? <span className="block truncate text-xs text-slate-500">{categoryBreadcrumb(category.parent_id, workspace.categories)}</span> : null}
          {opens ? <span className="block truncate text-xs text-slate-500">{children.map((child) => child.category.name).join(', ')}</span> : null}
        </span>
        {opens ? <ChevronRight size={16} className="shrink-0 text-slate-400" aria-hidden /> : null}
      </button>
    );
  };

  return (
    <div className="space-y-3">
      <SearchField
        size="lg"
        autoFocus={autoFocus}
        value={search}
        onChange={setSearch}
        label="Αναζήτηση κατηγορίας"
        placeholder="Γράψτε, π.χ. ρεύμα, πέτρες…"
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || !term) return;
          event.preventDefault();
          if (nodes.length > 0) onChange(nodes[0].category.id);
        }}
      />
      {inside && !term ? (
        <Button variant="quiet" size="sm" icon={ChevronLeft} onClick={() => setInsideId(inside.category.parent_id)}>{inside.category.name}: πίσω</Button>
      ) : null}
      {nodes.length === 0 && term ? <p className="py-2 text-sm text-slate-500">Δεν υπάρχει «{search.trim()}». Μπορείτε να το προσθέσετε εδώ.</p> : null}
      <div className="grid gap-2 sm:grid-cols-2">
        {nodes.slice(0, 24).map((node) => tile(node))}
        {inside && !term ? tile(inside, true) : null}
      </div>
      <Button variant="quiet" size="sm" icon={Plus} className="max-w-full" onClick={() => setCreating({ parent_id: term ? null : inside?.category.id ?? null, name: search.trim() || undefined })}>
        <span className="truncate">{search.trim() ? `Νέα κατηγορία «${search.trim()}»` : inside ? `Νέα μέσα στα «${inside.category.name}»` : 'Νέα κατηγορία'}</span>
      </Button>
      {creating ? (
        <CategoryEditorModal
          workspace={workspace}
          parties={parties}
          initial={creating}
          onClose={() => setCreating(null)}
          onSaved={(saved) => { setCreating(null); setSearch(''); onChange(saved.id); }}
        />
      ) : null}
    </div>
  );
}
