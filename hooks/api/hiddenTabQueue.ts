/**
 * Holds live-update refreshes while the tab is hidden and runs them when the user comes back.
 *
 * The connection stays open, so nothing is missed; only the downloads wait. A tab left open overnight used to
 * download everything again after every change made on any other device.
 */
export interface LiveChange {
  table?: string;
  eventType?: string;
  new?: Record<string, unknown>;
  old?: Record<string, unknown>;
}

const MAX_HELD_CATALOGUE_CHANGES = 200;

export function createHiddenTabQueue(options: {
  isHidden: () => boolean;
  /** Tables where the changed row matters, because it says which SKU to refresh. */
  keepsRow: (table: string) => boolean;
  /** One change that makes the whole catalogue refresh, used when too many rows were held. */
  fullCatalogueChange: LiveChange;
  apply: (change: LiveChange) => void;
}) {
  const heldTables = new Set<string>();
  let heldRows: LiveChange[] = [];
  let heldTasks = new Map<string, () => void>();

  return {
    change(change: LiveChange) {
      if (!options.isHidden()) { options.apply(change); return; }
      if (!change.table) return;
      if (!options.keepsRow(change.table)) heldTables.add(change.table);
      else if (heldRows.length < MAX_HELD_CATALOGUE_CHANGES) heldRows.push(change);
      else heldRows[0] = options.fullCatalogueChange;
    },
    /** A later task with the same id replaces the earlier one. */
    task(id: string, run: () => void) {
      if (options.isHidden()) heldTasks.set(id, run);
      else run();
    },
    flush() {
      const tables = [...heldTables];
      const rows = heldRows;
      const tasks = [...heldTasks.values()];
      heldTables.clear();
      heldRows = [];
      heldTasks = new Map();
      tables.forEach((table) => options.apply({ table }));
      rows.forEach(options.apply);
      tasks.forEach((run) => run());
    },
  };
}
