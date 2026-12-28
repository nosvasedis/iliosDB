import React from 'react';
import type { InspectionEvidenceSource } from '../../features/inspection/types';

export const evidenceCategories: Record<string, string> = {
  books: 'Βιβλία και δηλώσεις', purchases: 'Αγορές', materials: 'Υλικά', subcontracting: 'Αποστολές προς τεχνίτες',
  inventory: 'Απογραφή / απαλλαγή απογραφής', provider: 'Σύμβαση και δήλωση παρόχου', other: 'Άλλη πηγή',
};

const fieldClass = 'mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-normal text-slate-900 outline-hidden transition-colors hover:border-slate-300 focus:border-laurel-500 focus:ring-3 focus:ring-laurel-500/15';

export default function EvidenceSourcesEditor({ value, onChange }: { value: InspectionEvidenceSource[]; onChange: (value: InspectionEvidenceSource[]) => void }) {
  const update = (id: string, patch: Partial<InspectionEvidenceSource>) => onChange(value.map((row) => row.id === id
    ? { ...row, ...patch, confirmed: false, verifiedAt: null } : row));
  return <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
    <h3 className="font-display text-lg font-bold text-slate-900">Πηγές στοιχείων για έλεγχο</h3>
    <p className="text-sm text-slate-600">Καταγράψτε πού βρίσκονται τα βιβλία, οι αγορές, τα στοιχεία υλικών/τεχνιτών και η τεκμηρίωση απογραφής ή απαλλαγής. Η επιβεβαίωση αφορά τη διαθεσιμότητα του αρχείου.</p>
    {value.map((source) => <fieldset key={source.id} className="grid gap-3 border-t border-slate-200 pt-4 sm:grid-cols-2">
      <legend className="pr-2 text-sm font-semibold text-slate-900">{source.title || 'Πηγή στοιχείων'}</legend>
      <label className="text-xs font-semibold text-slate-600">Κατηγορία<select className={fieldClass} value={source.category} onChange={(e) => update(source.id, { category: e.target.value })}>{Object.entries(evidenceCategories).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      {([['title','Αρχείο / τίτλος'],['location','Θέση φύλαξης / σύστημα'],['responsible','Υπεύθυνος διάθεσης'],['periodFrom','Περίοδος από'],['periodTo','Περίοδος έως']] as const).map(([key, label]) =>
        <label key={key} className="text-xs font-semibold text-slate-600">{label}<input type={key.startsWith('period') ? 'date' : 'text'} className={fieldClass} value={source[key]} onChange={(e) => update(source.id, { [key]: e.target.value })} /></label>)}
      <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={source.confirmed} disabled={!source.title.trim() || !source.location.trim() || !source.responsible.trim() || !source.periodFrom || !source.periodTo || source.periodFrom > source.periodTo}
        onChange={(e) => onChange(value.map((row) => row.id === source.id ? { ...row, confirmed: e.target.checked, verifiedAt: e.target.checked ? new Date().toISOString() : null } : row))} />Επιβεβαιώθηκε ότι το αρχείο είναι διαθέσιμο</label>
      <button type="button" className="justify-self-start rounded-lg px-2 py-1.5 text-left text-sm font-semibold text-red-700 transition-colors hover:bg-red-50 sm:justify-self-end" onClick={() => onChange(value.filter((row) => row.id !== source.id))}>Αφαίρεση πηγής</button>
    </fieldset>)}
    <button type="button" className="inline-flex h-10 items-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 disabled:opacity-50" disabled={value.length >= 100} onClick={() => onChange([...value, { id: crypto.randomUUID(), category: 'books', title: '', periodFrom: '', periodTo: '', location: '', responsible: '', confirmed: false, verifiedAt: null }])}>Προσθήκη πηγής</button>
    <p className="text-xs text-slate-500">Οι αλλαγές αποθηκεύονται με την αποθήκευση ρυθμίσεων παραστατικών.</p>
  </section>;
}
