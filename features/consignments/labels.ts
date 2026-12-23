import type { ConsignmentStatus, FinancialStatus } from '../../types';

export const CONSIGNMENT_STATUS_LABELS: Record<ConsignmentStatus, string> = {
  draft: 'Πρόχειρη',
  pending_handoff: 'Προς παράδοση',
  active: 'Ενεργή',
  partially_settled: 'Μερικώς τακτοποιημένη',
  completed: 'Ολοκληρωμένη',
  cancelled: 'Ακυρωμένη',
};

export const FINANCIAL_STATUS_LABELS: Record<FinancialStatus, string> = {
  not_due: 'Δεν οφείλεται ακόμη',
  due: 'Οφειλή',
  partial: 'Μερική εξόφληση',
  paid: 'Εξοφλημένη',
};

export const SETTLEMENT_STATUS_LABELS = {
  due: 'Οφειλή',
  partial: 'Μερική εξόφληση',
  paid: 'Εξοφλημένη',
  reversed: 'Αντεστραμμένη',
} as const;

export const CONSIGNMENT_RETURN_STATUS_LABELS = {
  inspection: 'Σε έλεγχο',
  restocked: 'Επανατοποθετήθηκε',
  production: 'Στην Παραγωγή',
  damaged: 'Ζημιά / διαφορά',
  reversed: 'Αντεστραμμένη',
} as const;

export const FULFILLMENT_MODE_LABELS = {
  sale: 'Πώληση',
  consignment: 'Παρακαταθήκη',
} as const;

export const CONSIGNMENT_EVENT_LABELS: Record<string, string> = {
  offer_set: 'Συμφωνία συνολικής προσφοράς',
  offer_removed: 'Αφαίρεση συνολικής προσφοράς',
  deleted: 'Διαγραφή Παρακαταθήκης',
  created: 'Δημιουργία',
  updated: 'Επεξεργασία',
  handed_off: 'Παράδοση στον πελάτη',
  price_overridden: 'Αλλαγή κλειδωμένης τιμής',
  sale_recorded: 'Δήλωση πώλησης',
  payment_recorded: 'Είσπραξη',
  return_received: 'Παραλαβή επιστροφής',
  return_routed: 'Δρομολόγηση επιστροφής',
  sale_reversed: 'Αντιστροφή πώλησης',
  return_reversed: 'Αντιστροφή επιστροφής',
  cancelled: 'Ακύρωση',
  legal_draft_created: 'Πρόχειρο παραστατικό',
};
