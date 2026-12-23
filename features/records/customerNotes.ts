/** Τι εκκρεμεί με έναν πελάτη, όπως το περιγράφει κάθε ενότητα για τη δική της δουλειά. */
export interface CustomerNote {
  /** Πόσο ψηλά ανεβαίνει ο πελάτης στις προτάσεις. */
  weight: number;
  chips: Array<{ tone: 'external' | 'danger' | 'info' | 'success' | 'warning'; text: string }>;
}

export type CustomerNotes = Map<string, CustomerNote>;
