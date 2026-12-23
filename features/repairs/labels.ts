import type { RepairOriginType, RepairStatus } from '../../types';

export const REPAIR_STATUS_LABELS: Record<RepairStatus, string> = {
  received: 'Παραλήφθηκε',
  in_production: 'Στην Παραγωγή',
  quality_check: 'Ποιοτικός έλεγχος',
  ready_for_return: 'Έτοιμο για παράδοση',
  delivered: 'Παραδόθηκε',
  on_hold: 'Σε αναμονή',
  irreparable: 'Μη επισκευάσιμο',
  cancelled: 'Ακυρώθηκε',
};

export const REPAIR_ORIGIN_LABELS: Record<RepairOriginType, string> = {
  recorded_sale: 'Καταγεγραμμένη πώληση',
  legacy_own: 'Παλαιό δικό μας χωρίς καταχώριση',
  third_party: 'Προϊόν άλλης προέλευσης',
};

export const REPAIR_CHARGE_TYPE_LABELS = {
  warranty: 'Δωρεάν / εγγύηση',
  chargeable: 'Χρεώσιμη',
  unrecorded: 'Χωρίς καταχώριση χρέωσης',
} as const;

export const REPAIR_COST_TYPE_LABELS = {
  labor: 'Εργασία',
  material: 'Υλικό',
  component: 'Εξάρτημα',
  external: 'Εξωτερική εργασία',
} as const;

export const REPAIR_EVENT_LABELS: Record<string, string> = {
  received: 'Παραλαβή',
  production_stage_changed: 'Αλλαγή σταδίου Παραγωγής',
  production_completed: 'Ολοκλήρωση Παραγωγής',
  removed_from_production: 'Αφαίρεση από Παραγωγή',
  returned_to_production: 'Επιστροφή στην Παραγωγή',
  archived: 'Αρχειοθέτηση',
  unarchived: 'Ανάκτηση από αρχείο',
  quality_passed: 'Επιτυχής ποιοτικός έλεγχος',
  quality_failed_rework: 'Αποτυχία ελέγχου / επανεργασία',
  delivered: 'Παράδοση',
  status_changed: 'Αλλαγή κατάστασης',
  cost_recorded: 'Καταγραφή κόστους',
  charge_updated: 'Ενημέρωση χρέωσης',
  legal_draft_created: 'Πρόχειρο παραστατικό',
};

export const REPAIR_ATTACHMENT_TYPE_LABELS = {
  intake: 'Παραλαβή',
  quality: 'Ποιοτικός έλεγχος',
  other: 'Άλλο',
} as const;

export const REPAIR_QUALITY_STATUS_LABELS = {
  pending: 'Εκκρεμεί',
  passed: 'Επιτυχής',
  failed: 'Αποτυχία',
} as const;
