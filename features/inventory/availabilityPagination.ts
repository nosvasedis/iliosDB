export const INVENTORY_AVAILABILITY_PAGE_SIZE = 1000;
/** The first page tells how many there are; the others then travel two at a time: each one makes the database compute the whole view. */
const PAGES_AT_ONCE = 2;

export interface InventoryAvailabilityPage<Row> {
  rows: Row[];
  totalCount: number | null;
}

export type InventoryAvailabilityPageLoader<Row> = (
  from: number,
  to: number,
  includeCount: boolean,
) => Promise<InventoryAvailabilityPage<Row>>;

/**
 * PostgREST limits a response to the project's configured maximum row count.
 * Inventory must therefore be read in verified pages; a partial catalogue must
 * never be mistaken for legitimate zero balances.
 */
export async function loadAllInventoryAvailabilityPages<Row>(
  loadPage: InventoryAvailabilityPageLoader<Row>,
  getIdentity: (row: Row) => string,
  pageSize = INVENTORY_AVAILABILITY_PAGE_SIZE,
): Promise<Row[]> {
  if (!Number.isInteger(pageSize) || pageSize <= 0) {
    throw new Error('Δεν ήταν δυνατή η ανάγνωση των υπολοίπων αποθέματος. Το μέγεθος σελίδας δεν είναι έγκυρο. Δεν μεταβλήθηκε κανένα δεδομένο. Ανανεώστε τη σελίδα και δοκιμάστε ξανά.');
  }

  const first = await loadPage(0, pageSize - 1, true);
  const expectedCount = first.totalCount;
  if (expectedCount === null || !Number.isInteger(expectedCount) || expectedCount < 0) {
    throw new Error('Δεν ήταν δυνατή η επαλήθευση των υπολοίπων αποθέματος. Η βάση δεδομένων δεν επέστρεψε το συνολικό πλήθος εγγραφών. Δεν μεταβλήθηκε κανένα δεδομένο. Ανανεώστε τη σελίδα και δοκιμάστε ξανά.');
  }

  const rows: Row[] = [...first.rows];
  if (first.rows.length === pageSize) {
    const starts: number[] = [];
    for (let from = pageSize; from < expectedCount; from += pageSize) starts.push(from);
    for (let index = 0; index < starts.length; index += PAGES_AT_ONCE) {
      const pages = await Promise.all(starts.slice(index, index + PAGES_AT_ONCE).map((from) => loadPage(from, from + pageSize - 1, false)));
      pages.forEach((page) => rows.push(...page.rows));
    }
  }

  if (rows.length !== expectedCount) {
    throw new Error(`Η φόρτωση των υπολοίπων αποθέματος δεν ολοκληρώθηκε. Ανακτήθηκαν ${rows.length.toLocaleString('el-GR')} από ${expectedCount.toLocaleString('el-GR')} εγγραφές. Δεν μεταβλήθηκε κανένα δεδομένο. Ανανεώστε τη σελίδα και δοκιμάστε ξανά.`);
  }

  const identities = new Set<string>();
  for (const row of rows) {
    const identity = getIdentity(row);
    if (identities.has(identity)) {
      throw new Error('Η φόρτωση των υπολοίπων αποθέματος εντόπισε διπλή θέση αποθέματος. Δεν μεταβλήθηκε κανένα δεδομένο. Ανανεώστε τη σελίδα και, αν το πρόβλημα παραμένει, επικοινωνήστε με τον διαχειριστή.');
    }
    identities.add(identity);
  }

  return rows;
}
