import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronRight, FolderPlus, FolderTree, Plus } from 'lucide-react';
import type { Supplier } from '../../types';
import { useUI } from '../UIProvider';
import { useFinanceMutation } from '../../hooks/api/useFinance';
import { financeRepository } from '../../features/finance/repository';
import {
  buildCategoryTree,
  categoryBreadcrumb,
  categoryColor,
  categoryIconKey,
  categoryLevelLabel,
  reorderSiblings,
  type FinanceCategoryNode,
} from '../../features/finance/categoryTree';
import { formatEuro } from '../../features/finance/financeMath';
import type { FinanceCategory, FinanceWorkspace } from '../../features/finance/types';
import { CategoryForm } from './CategoryEditor';
import EmptyState from '../ui/EmptyState';
import { Button, IconButton, SearchField } from '../ui/kit';
import { CategoryGlyph, FinanceModal } from './financeUi';

/** Full tree editor: every Είδος, Ενότητα and Υποενότητα with add / edit / reorder at hand. */
export default function CategoryManager({ workspace, parties, onClose, initialSelection }: {
  workspace: FinanceWorkspace;
  parties: Supplier[];
  onClose: () => void;
  initialSelection?: Partial<FinanceCategory>;
}) {
  const { showToast } = useUI();
  const [showArchived, setShowArchived] = useState(false);
  const [search, setSearch] = useState('');
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<Partial<FinanceCategory> | null>(initialSelection || null);
  const tree = useMemo(() => buildCategoryTree(workspace.categories, showArchived), [workspace.categories, showArchived]);
  const usage = useMemo(() => {
    const counts = new Map<string, number>();
    workspace.expenses.forEach((expense) => counts.set(expense.category_id, (counts.get(expense.category_id) || 0) + 1));
    return counts;
  }, [workspace.expenses]);
  const reorder = useFinanceMutation((updates: Array<Pick<FinanceCategory, 'id' | 'parent_id' | 'position'>>) => financeRepository.saveCategoryOrder(updates));

  const live = editing?.id ? workspace.categories.find((row) => row.id === editing.id) || editing : editing;
  const term = search.trim().toLocaleLowerCase('el');
  const matches = (node: FinanceCategoryNode): boolean =>
    !term || categoryBreadcrumb(node.category.id, workspace.categories).toLocaleLowerCase('el').includes(term) || node.children.some(matches);

  const move = async (category: FinanceCategory, direction: -1 | 1) => {
    const updates = reorderSiblings(category.id, direction, workspace.categories);
    if (updates.length) await reorder.mutateAsync(updates).catch((error) => showToast(error.message, 'error'));
  };

  const renderNode = (node: FinanceCategoryNode): React.ReactNode => {
    if (!matches(node)) return null;
    const { category } = node;
    const active = live?.id === category.id;
    const isCollapsed = collapsed.has(category.id) && !term;
    const count = usage.get(category.id) || 0;
    return (
      <div key={category.id}>
        <div
          className={`group flex items-center gap-1 rounded-lg py-0.5 pr-1 transition-colors ${active ? 'bg-laurel-50' : 'hover:bg-slate-50'} ${category.is_archived ? 'opacity-60' : ''}`}
          style={{ paddingLeft: 2 + node.depth * 20 }}
        >
          <button
            type="button"
            onClick={() => setCollapsed((previous) => { const next = new Set(previous); if (next.has(category.id)) next.delete(category.id); else next.add(category.id); return next; })}
            className={`rounded-sm p-0.5 text-slate-400 ${node.children.length ? '' : 'invisible'}`}
            aria-label={isCollapsed ? 'Ανάπτυξη' : 'Σύμπτυξη'}
          >
            <ChevronRight size={14} className={`transition-transform ${isCollapsed ? '' : 'rotate-90'}`} />
          </button>
          <button type="button" onClick={() => setEditing(category)} className="flex min-w-0 flex-1 items-center gap-2 py-0.5 text-left">
            <CategoryGlyph icon={categoryIconKey(category.id, workspace.categories)} color={categoryColor(category.id, workspace.categories)} size="sm" />
            <span className={`truncate text-sm ${node.depth === 0 || active ? 'font-semibold text-slate-900' : 'text-slate-700'}`}>{category.name}</span>
            {category.monthly_budget ? <span className="hidden shrink-0 text-xs tabular-nums text-slate-500 sm:inline">{formatEuro(category.monthly_budget, 0)}/μ</span> : null}
            {count > 0 && <span className="ml-auto shrink-0 pr-1 text-xs tabular-nums text-slate-500" title="Καταχωρίσεις">{count}</span>}
          </button>
          <div className="flex shrink-0 items-center">
            <IconButton size="sm" icon={Plus} label={`Νέα ${categoryLevelLabel(node.depth + 1).toLocaleLowerCase('el')} μέσα στην «${category.name}»`} onClick={() => setEditing({ parent_id: category.id })} />
            <IconButton size="sm" icon={ArrowUp} label="Πάνω" className="hidden! sm:inline-grid!" onClick={() => move(category, -1)} />
            <IconButton size="sm" icon={ArrowDown} label="Κάτω" className="hidden! sm:inline-grid!" onClick={() => move(category, 1)} />
          </div>
        </div>
        {!isCollapsed && node.children.map(renderNode)}
      </div>
    );
  };

  return (
    <FinanceModal icon={FolderTree} title="Κατηγορίες εξόδων" onClose={onClose} size="xl" flush>
      {/* Two panes side by side, each with its own scroll; one under the other on small screens. */}
      <div className="grid min-h-0 flex-1 overflow-y-auto lg:h-[75vh] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:grid-rows-[minmax(0,1fr)] lg:overflow-hidden">
        <div className="flex min-h-0 min-w-0 flex-col">
          <div className="space-y-3 px-5 pb-3 pt-4">
            <div className="flex flex-wrap items-center gap-2">
              <SearchField value={search} onChange={setSearch} label="Αναζήτηση κατηγορίας" placeholder="Αναζήτηση…" className="min-w-40 flex-1" />
              <Button icon={FolderPlus} onClick={() => setEditing({ parent_id: null })}>Νέο Είδος</Button>
            </div>
            <label className="flex w-fit items-center gap-2 text-sm text-slate-600">
              <input type="checkbox" checked={showArchived} onChange={(event) => setShowArchived(event.target.checked)} className="h-4 w-4 accent-ink" />
              Αρχειοθετημένες
            </label>
          </div>
          <div className="max-h-[50vh] flex-1 space-y-0.5 overflow-y-auto border-t border-slate-100 px-3 py-2 custom-scrollbar lg:max-h-none">{tree.map(renderNode)}</div>
        </div>

        <div className="flex min-h-0 min-w-0 flex-col border-t border-slate-200 lg:border-l lg:border-t-0">
          {live ? (
            <CategoryForm
              workspace={workspace}
              parties={parties}
              initial={live}
              onNavigate={setEditing}
              onDeleted={() => setEditing(null)}
              onCancel={() => setEditing(null)}
              onSaved={(saved) => setEditing(saved)}
            />
          ) : (
            <EmptyState
              variant="plain"
              icon={FolderTree}
              title="Επιλέξτε κατηγορία για επεξεργασία"
              hint="Είδος › Ενότητα › Υποενότητα, σε όσο βάθος θέλετε. Το + προσθέτει υποκατηγορία μέσα στην κατηγορία."
              className="h-full"
            />
          )}
        </div>
      </div>
    </FinanceModal>
  );
}
