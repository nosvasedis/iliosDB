import { describe, expect, it } from 'vitest';
import { buildCustomerIndex, buildStockMap, calendarDaysUntil, describeDaysUntil, highlightSegments, matchesSearch, pieceFromOption, resolvePieceText, searchCustomers, splitPieceQuery, stockKey, suggestPieces } from '../../features/records';
import { buildConsignmentNotes, createEmptyConsignmentDraftRow, mergePieceIntoRows } from '../../features/consignments';
import { buildRepairNotes, hasQuickFault, repairStepIndex, toggleQuickFault } from '../../features/repairs';
import type { Product } from '../../types';

const customers = [
  { id: '1', full_name: 'ΠΑΠΑΔΟΠΟΥΛΟΣ ΓΕΩΡΓΙΟΣ', mobile_phone: '694 123 4567', vat_number: '012345678', address: 'Τσιμισκή 10, 54623 - Θεσσαλονίκη' },
  { id: '2', full_name: 'Χρύσα Ιωάννου', customer_code: '77' },
  { id: '3', full_name: 'Κοσμηματοπωλείο Παπά', address: 'Ερμού 5, Αθήνα' },
];

describe('αναζήτηση πελατών', () => {
  const index = buildCustomerIndex(customers);
  const ids = (query: string) => searchCustomers(index, query).map((customer) => customer.id);

  it('αγνοεί τόνους, κεφαλαία και τη σειρά των λέξεων', () => {
    expect(ids('γεώργιος παπαδ')).toEqual(['1']);
    expect(ids('ιωαννου χρυσα')).toEqual(['2']);
  });

  it('δέχεται greeklish', () => {
    expect(ids('papadopoulos')).toEqual(['1']);
    expect(ids('xrysa')).toEqual(['2']);
    expect(ids('kosmimatopolio')).toEqual(['3']);
  });

  it('βρίσκει με τηλέφωνο, ΑΦΜ, κωδικό πελάτη και περιοχή', () => {
    expect(ids('6941234')).toEqual(['1']);
    expect(ids('012345')).toEqual(['1']);
    expect(ids('77')[0]).toBe('2');
    expect(ids('θεσσαλονικη')).toEqual(['1']);
    expect(ids('ζζζ')).toEqual([]);
  });

  it('βάζει πρώτους όσους αρχίζουν με ό,τι γράφτηκε', () => {
    expect(ids('παπα')[0]).toBe('1');
    expect(ids('παπα')).toContain('3');
  });
});

describe('αναζήτηση εγγραφών και επισήμανση', () => {
  it('ταιριάζει κάθε λέξη σε οποιοδήποτε πεδίο', () => {
    expect(matchesSearch(['ΠΑΡ-000012', 'Χρύσα Ιωάννου', 'DA100X'], 'da100 χρυσ')).toBe(true);
    expect(matchesSearch(['Σπασμένο κούμπωμα'], 'koumpoma')).toBe(true);
    expect(matchesSearch(['Σπασμένο κούμπωμα'], 'πετρα')).toBe(false);
  });

  it('επισημαίνει τα γράμματα του αρχικού κειμένου', () => {
    expect(highlightSegments('Γιώργος', 'γιω')).toEqual([{ text: 'Γιώ', hit: true }, { text: 'ργος', hit: false }]);
    expect(highlightSegments('Νίκη', '')).toEqual([{ text: 'Νίκη', hit: false }]);
  });

  it('περιγράφει σχετικές ημερομηνίες', () => {
    const now = new Date(2026, 10, 30, 23, 30);
    expect(calendarDaysUntil('2026-12-05', now)).toBe(5);
    expect(calendarDaysUntil('2026-11-27T10:00:00Z', now)).toBe(-3);
    expect(calendarDaysUntil(null, now)).toBeNull();
    expect(describeDaysUntil(0)).toBe('σήμερα');
    expect(describeDaysUntil(-3)).toBe('πριν 3 ημέρες');
  });
});

const products = [
  { sku: 'DA100', prefix: 'DA', category: 'Δαχτυλίδι', gender: 'Women', variants: [{ suffix: 'P', selling_price: 20 }, { suffix: 'X', selling_price: 25 }] },
  { sku: 'BR200', prefix: 'BR', category: 'Βραχιόλι', gender: 'Women', variants: [] },
] as unknown as Product[];

describe('έξυπνη πληκτρολόγηση κωδικών', () => {
  it('χωρίζει κωδικό, μέγεθος και ποσότητα', () => {
    expect(splitPieceQuery('da100x 52 x3')).toEqual({ term: 'DA100X', sizeToken: '52', quantity: 3 });
    expect(splitPieceQuery('br200*2')).toEqual({ term: 'BR200', quantity: 2 });
    expect(splitPieceQuery('δαχτυλίδι ασημί').term).toBe('ΔΑΧΤΥΛΊΔΙ ΑΣΗΜΊ');
  });

  it('με Enter αναγνωρίζει πλήρη κωδικό με μέγεθος και ποσότητα', () => {
    expect(resolvePieceText('da100x 52 x3', products).piece).toMatchObject({ sku: 'DA100', variantSuffix: 'X', sizeInfo: '52', quantity: 3 });
    expect(resolvePieceText('br200*2', products).piece).toMatchObject({ sku: 'BR200', variantSuffix: '', quantity: 2 });
    expect(resolvePieceText('da100', products).reason).toBe('needs-variant');
    expect(resolvePieceText('zz999', products).reason).toBe('not-found');
  });

  it('ομαδοποιεί τις παραλλαγές κάτω από το μητρώο', () => {
    const groups = suggestPieces(products, 'DA1');
    expect(groups).toHaveLength(1);
    expect(groups[0].options.map((option) => option.displaySku)).toEqual(['DA100P', 'DA100X']);
  });

  it('μια πρόταση κρατά το μέγεθος, ή διαβάζει τον άσχετο αριθμό ως ποσότητα', () => {
    const option = suggestPieces(products, 'DA100X')[0].options[0];
    expect(pieceFromOption(option, splitPieceQuery('da100x 54'))).toMatchObject({ sizeInfo: '54', quantity: null });
    expect(pieceFromOption(option, splitPieceQuery('da100x 3'))).toMatchObject({ sizeInfo: '', quantity: 3 });
  });

  it('αθροίζει το ελεύθερο απόθεμα της αποθήκης', () => {
    const rows = [
      { productSku: 'DA100', variantSuffix: 'X', sizeInfo: '52', warehouseId: 'a', onHand: 3, reserved: 1 },
      { productSku: 'DA100', variantSuffix: 'X', sizeInfo: '54', warehouseId: 'a', onHand: 2, reserved: 0 },
      { productSku: 'DA100', variantSuffix: 'X', sizeInfo: '', warehouseId: 'b', onHand: 9, reserved: 0 },
    ] as any;
    expect(buildStockMap(rows, 'a').get(stockKey('DA100', 'X'))).toBe(4);
  });
});

describe('προσθήκη τεμαχίων σε Παρακαταθήκη', () => {
  const pricing = { unitCost: 5, unitPrice: 12 };
  const piece = { sku: 'BR200', variantSuffix: '', sizeInfo: '', quantity: null };

  it('δεύτερη σάρωση του ίδιου κωδικού αυξάνει την ποσότητα', () => {
    const first = mergePieceIntoRows([], piece, () => createEmptyConsignmentDraftRow(), pricing);
    const second = mergePieceIntoRows(first.rows, { ...piece, quantity: 2 }, () => createEmptyConsignmentDraftRow(), pricing);
    expect(second.rows).toHaveLength(1);
    expect(second.rows[0]).toMatchObject({ quantity: 3, unitPrice: 12, unitCost: 5 });
    expect(second.rowId).toBe(first.rowId);
  });

  it('συμπληρώνει την κενή γραμμή του πελάτη και ξεχωρίζει τα μεγέθη', () => {
    const blank = createEmptyConsignmentDraftRow({ customerId: 'c1' });
    const first = mergePieceIntoRows([blank], piece, () => createEmptyConsignmentDraftRow(), pricing);
    expect(first.rows).toHaveLength(1);
    expect(first.rows[0]).toMatchObject({ id: blank.id, customerId: 'c1', sku: 'BR200', quantity: 1 });
    const sized = mergePieceIntoRows(first.rows, { ...piece, sizeInfo: '19cm' }, () => createEmptyConsignmentDraftRow(), pricing);
    expect(sized.rows).toHaveLength(2);
  });
});

describe('συχνές εργασίες επισκευής', () => {
  it('προσθέτει και αφαιρεί χωρίς να πειράζει το υπόλοιπο κείμενο', () => {
    const one = toggleQuickFault('', 'Κόλληση');
    const two = toggleQuickFault(one, 'Γυάλισμα');
    expect(two).toBe('Κόλληση, γυάλισμα');
    expect(hasQuickFault(two, 'Γυάλισμα')).toBe(true);
    expect(toggleQuickFault(two, 'Κόλληση')).toBe('Γυάλισμα');
    expect(toggleQuickFault('Σπασμένη αλυσίδα', 'Αλυσίδα')).toBe('Σπασμένη αλυσίδα, αλυσίδα');
    expect(toggleQuickFault('Επανεπισκευή μετά από ΕΠ-1: κόλληση', 'Κόλληση')).toBe('Επανεπισκευή μετά από ΕΠ-1:');
  });
});

describe('εικόνα πελάτη και πορεία επισκευής', () => {
  it('περιγράφει τι εκκρεμεί με κάθε πελάτη, χωριστά για κάθε ενότητα', () => {
    const summary = { pending: 4, value: 100, cost: 50, due: 30, openReturns: 0, overdue: true, dueSoon: false };
    const bundle = (status: string, patch = {}) => ({ entry: { customer_id: 'c', status, created_at: '' }, lines: [], settlements: [], returns: [], summary: { ...summary, ...patch } }) as any;
    const held = buildConsignmentNotes([bundle('active'), bundle('completed', { pending: 0, due: 0, overdue: false })]).get('c')!;
    expect(held.weight).toBe(1);
    expect(held.chips.map((chip) => chip.text)).toEqual(['4 τεμ. σε παρακαταθήκη', 'εκπρόθεσμος επανέλεγχος', expect.stringContaining('30,00')]);

    const repairs = [
      { id: '1', customer_id: 'c', status: 'ready_for_return', is_archived: false },
      { id: '2', customer_id: 'c', status: 'delivered', is_archived: false },
      { id: '3', customer_id: 'c', status: 'received', is_archived: true },
    ] as any[];
    const charge = (amount: number) => ({ charge_type: 'chargeable', amount, paid_amount: 0 }) as any;
    const bench = buildRepairNotes(repairs, new Map([['1', charge(15)], ['2', charge(5)], ['3', charge(99)]])).get('c')!;
    expect(bench.weight).toBe(1);
    expect(bench.chips.map((chip) => chip.text)).toEqual(['1 ανοιχτή επισκευή', '1 προς παράδοση', expect.stringContaining('20,00')]);
  });

  it('δείχνει σε ποιο στάδιο βρίσκεται η επισκευή', () => {
    expect(repairStepIndex('quality', 'quality_check', false)).toBe(2);
    expect(repairStepIndex('on_hold', 'on_hold', true)).toBe(1);
    expect(repairStepIndex('history', 'delivered', false)).toBe(4);
  });
});
