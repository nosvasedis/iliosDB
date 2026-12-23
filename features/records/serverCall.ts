import { isLocalMode, supabase } from '../../lib/supabase';

const NO_CONNECTION = 'Η ενέργεια απαιτεί ενεργή σύνδεση. Δεν πραγματοποιήθηκε καμία μεταβολή.';

export function operationKey(prefix: string): string {
  return `${prefix}:${crypto.randomUUID()}`;
}

export function assertOnline(): void {
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  if (isLocalMode || offline) throw new Error(NO_CONNECTION);
}

export function serverErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String((error as any)?.message || error || '');
  if (!message) return 'Η ενέργεια δεν ολοκληρώθηκε.';
  if (/network|fetch|offline/i.test(message)) {
    return NO_CONNECTION;
  }
  return message;
}

export async function readRows<T>(table: string, orderColumn = 'created_at'): Promise<T[]> {
  const { data, error } = await supabase.from(table).select('*').order(orderColumn, { ascending: false });
  if (error) throw new Error(serverErrorMessage(error));
  return (data || []) as T[];
}
