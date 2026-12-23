import React, { useMemo, useState } from 'react';
import { Plus, Wallet } from 'lucide-react';
import type { Product, Supplier } from '../../types';
import BookedResourceQuantitiesPanel from './BookedResourceQuantitiesPanel';
import { useAuth } from '../AuthContext';
import { useFinanceWorkspace } from '../../hooks/api/useFinance';
import { useMaterials } from '../../hooks/api/useMaterials';
import { useSettings } from '../../hooks/api/useSettings';
import { useSuppliers } from '../../hooks/api/useSuppliers';
import { buildPartyBalances, buildPartyStatement } from '../../features/finance/expenseLedger';
import { formatEuro, toIsoDate } from '../../features/finance/financeMath';
import type { FinanceExpense } from '../../features/finance/types';
import ExpenseEditor from './ExpenseEditor';
import PaymentModal from './PaymentModal';
import RateCardEditor from './RateCardEditor';
import { Button } from '../ui/kit';
import { BalanceFigures, PartyStatementTable } from './PartyStatement';
import { EmptyNote, SectionCard } from './financeUi';

/** «Οικονομικά» tab of a supplier: balance, καρτέλα, payment and (for partners) rate card. */
export default function SupplierFinancePanel({ supplier, products }: { supplier: Supplier; products: Product[] }) {
  const { profile } = useAuth();
  const isAdmin = profile?.role === 'admin';
  const workspaceQuery = useFinanceWorkspace(isAdmin);
  const suppliersQuery = useSuppliers();
  const materialsQuery = useMaterials();
  const settingsQuery = useSettings();
  const [paying, setPaying] = useState(false);
  const [editing, setEditing] = useState<Partial<FinanceExpense> | null>(null);
  const workspace = workspaceQuery.data;
  const parties = suppliersQuery.data || [];

  const balance = useMemo(() => {
    if (!workspace) return null;
    return buildPartyBalances(workspace.expenses, workspace.expensePayments, parties, toIsoDate(new Date()))
      .find((row) => row.partyId === supplier.id)
      || { partyId: supplier.id, party: supplier, billed: 0, paid: 0, balance: 0, credit: 0, open: [], overdue: 0 };
  }, [workspace, parties, supplier]);
  const statement = useMemo(() => (workspace ? buildPartyStatement(supplier.id, workspace.expenses, workspace.expensePayments, workspace.categories) : []), [workspace, supplier.id]);
  const purchaseExpenses = useMemo(() => workspace?.expenses.filter((expense) => expense.party_id === supplier.id) || [], [workspace, supplier.id]);

  if (!isAdmin) return <EmptyNote title="Μόνο για διαχειριστές" />;
  if (!workspace || !balance) return <div className="py-10 text-center text-sm text-slate-500">Φόρτωση…</div>;

  return (
    <div className="space-y-5 animate-in fade-in">
      <SectionCard
        title="Υπόλοιπο"
        actions={(
          <>
            <Button icon={Plus} onClick={() => setEditing({ party_id: supplier.id, category_id: supplier.default_category_id || undefined, billing: supplier.default_billing || undefined })}>Νέο έξοδο</Button>
            <Button variant="primary" icon={Wallet} onClick={() => setPaying(true)}>Πληρωμή</Button>
          </>
        )}
        bodyClassName="p-0"
      >
        <BalanceFigures balance={balance} />
      </SectionCard>

      <SectionCard title="Καρτέλα" subtitle={statement.length > 50 ? 'Οι 50 πιο πρόσφατες κινήσεις' : undefined} bodyClassName="border-t border-slate-200">
        {statement.length === 0 ? <EmptyNote title="Καμία κίνηση ακόμη" /> : <PartyStatementTable rows={[...statement].reverse().slice(0, 50)} />}
      </SectionCard>

      {materialsQuery.isSuccess && <BookedResourceQuantitiesPanel expenses={purchaseExpenses} categories={workspace.categories} materials={materialsQuery.data} products={products} periodLabel="Όλες οι καταγεγραμμένες αγορές αυτού του προμηθευτή" />}

      {supplier.kind === 'worker' && (
        <SectionCard title="Τιμοκατάλογος συνεργάτη">
          <RateCardEditor partyId={supplier.id} cards={workspace.rateCards.filter((card) => card.party_id === supplier.id)} materials={materialsQuery.data || []} />
        </SectionCard>
      )}

      {paying && <PaymentModal balance={balance} party={supplier} onClose={() => setPaying(false)} />}
      {editing && <ExpenseEditor workspace={workspace} parties={parties} settings={settingsQuery.data} initial={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
