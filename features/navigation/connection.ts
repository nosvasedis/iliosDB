export type ConnectionKind = 'local' | 'syncing' | 'pending' | 'online' | 'offline';

export interface ConnectionInput {
  isLocalMode: boolean;
  isOnline: boolean;
  isSyncing: boolean;
  pendingCount: number;
}

export interface ConnectionStatus {
  kind: ConnectionKind;
  label: string;
}

export const APP_VERSION_LABEL = 'IliosERP v1.0';

export function resolveConnection(input: ConnectionInput): ConnectionStatus {
  if (input.isLocalMode) {
    return { kind: 'local', label: 'Τοπική βάση — εργασία χωρίς σύνδεση cloud' };
  }
  if (!input.isOnline) {
    return { kind: 'offline', label: 'Εκτός σύνδεσης — οι αλλαγές θα συγχρονιστούν όταν επανέλθει το δίκτυο' };
  }
  if (input.isSyncing) {
    return { kind: 'syncing', label: 'Συγχρονισμός με το cloud σε εξέλιξη' };
  }
  if (input.pendingCount > 0) {
    const countLabel = input.pendingCount > 99 ? '99+' : String(input.pendingCount);
    return {
      kind: 'pending',
      label: `${countLabel} εκκρεμείς αλλαγές προς συγχρονισμό`,
    };
  }
  return { kind: 'online', label: 'Συνδεδεμένο με το cloud' };
}
