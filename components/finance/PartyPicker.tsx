import React, { useState } from 'react';
import { Check, Plus, X } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/supabase';
import type { Supplier } from '../../types';
import { searchText } from '../../features/finance/expenseSuggestions';
import type { FinancePartyKind } from '../../features/finance/types';
import { useUI } from '../UIProvider';
import { Button, IconButton } from '../ui/kit';
import { Field, inputClass } from './financeUi';

/** «Από ποιον»: a partner from the list, or a new one by name alone. The rest is filled in at Προμηθευτές. */
export default function PartyPicker({ parties, value, onChange, label = 'Από ποιον (προαιρετικό)', newKind = 'supplier' }: {
  parties: Supplier[];
  value: string;
  onChange: (id: string) => void;
  label?: string;
  newKind?: FinancePartyKind;
}) {
  const { showToast } = useUI();
  const queryClient = useQueryClient();
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const create = async () => {
    const clean = (name || '').trim();
    if (!clean || busy) return;
    const existing = parties.find((party) => searchText(party.name) === searchText(clean));
    if (existing) { onChange(existing.id); setName(null); return; }
    setBusy(true);
    try {
      if (navigator.onLine === false) throw new Error('Χρειάζεται σύνδεση στο ίντερνετ.');
      const before = new Set(parties.map((party) => party.id));
      await api.saveSupplier({ name: clean, kind: newKind });
      const fresh = await queryClient.fetchQuery<Supplier[]>({ queryKey: ['suppliers'], queryFn: api.getSuppliers, staleTime: 0 });
      const saved = fresh.find((party) => party.name === clean && !before.has(party.id));
      if (!saved) throw new Error('Δεν αποθηκεύτηκε. Δοκιμάστε ξανά.');
      onChange(saved.id);
      setName(null);
    } catch (error) {
      showToast((error as Error).message || 'Δεν αποθηκεύτηκε. Δοκιμάστε ξανά.', 'error');
    } finally {
      setBusy(false);
    }
  };

  if (name !== null) {
    return (
      <div role="group" aria-label="Νέος συνεργάτης">
        <Field label="Όνομα νέου συνεργάτη">
          <input
            autoFocus
            value={name}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); create(); } }}
            placeholder="π.χ. ΔΕΗ, Υδραυλικός Γιάννης"
            className={inputClass}
          />
        </Field>
        <div className="mt-2 flex gap-2">
          <Button size="sm" icon={Check} disabled={!name.trim() || busy} onClick={create}>Προσθήκη</Button>
          <IconButton size="sm" icon={X} label="Άκυρο" onClick={() => setName(null)} />
        </div>
      </div>
    );
  }
  return (
    <div className="flex items-end gap-2">
      <Field label={label} className="min-w-0 flex-1">
        <select value={value} onChange={(event) => onChange(event.target.value)} className={inputClass}>
          <option value="">Κανένας συγκεκριμένος</option>
          {[...parties].filter((party) => party.is_active !== false || party.id === value).sort((a, b) => a.name.localeCompare(b.name, 'el')).map((party) => (
            <option key={party.id} value={party.id}>{party.name}</option>
          ))}
        </select>
      </Field>
      <Button icon={Plus} onClick={() => setName('')}>Νέος</Button>
    </div>
  );
}
