import { describe, expect, it } from 'vitest';
import { useAppDatabase } from '../support/appDatabase';

const app = useAppDatabase(`insert into products(sku, prefix, category) values ('RN001', 'RN', 'Δαχτυλίδι')`);
const id = (n: number) => `50000000-0000-4000-8000-00000000000${n}`;
const archived = (n: number, kind: string, type: string, series: string | null = null, aa: string | null = null) =>
  app.exec(`insert into legal_documents(id, document_kind, aade_document_type, series, aa, status, source_kind, external_source, environment)
    values ('${id(n)}', '${kind}', '${type}', ${series ? `'${series}'` : 'null'}, ${aa ? `'${aa}'` : 'null'}, 'issued', 'aade_sync', 'aade_sync', 'prod')`);

describe('legal numbering', () => {
  const sequence = "legal_numbering_sequences where environment = 'prod' and series = 'ΤΙΜ'";

  it('moves only forward, and a used series keeps its name', async () => {
    await app.as('admin');
    await app.exec("update legal_numbering_sequences set next_aa = 5 where environment = 'prod' and series = 'ΤΙΜ'");
    expect((await app.refused(`update legal_numbering_sequences set next_aa = 4 where environment = 'prod' and series = 'ΤΙΜ'`)).message).toContain('δεν μπορεί να μειωθεί');
    expect((await app.refused(`update legal_numbering_sequences set series = 'ΝΕΑ' where environment = 'prod' and series = 'ΤΙΜ'`)).message).toContain('δεν μπορεί να μετονομαστεί');
    expect((await app.refused(`delete from ${sequence}`)).message).toContain('δεν μπορεί να διαγραφεί');
    await app.refused("update legal_numbering_sequences set environment = 'dev' where environment = 'prod' and series = 'ΤΙΜ'");
    expect(Number(await app.value(`select next_aa from ${sequence}`))).toBe(5);
    // An unused series may still be renamed.
    await app.exec("update legal_numbering_sequences set series = 'ΔΑΠ' where environment = 'prod' and series = 'ΔΑ'");
  });

  it('protects a series that has only archived documents', async () => {
    await archived(1, 'invoice', '1.1', 'ΤΙΜ', '37');
    await app.as('admin');
    expect((await app.refused(`delete from ${sequence}`)).message).toContain('δεν μπορεί να διαγραφεί');
    const preview = await app.value('select preview_legal_numbering_alignment()');
    expect(preview.changes.length).toBeGreaterThan(0);
    expect(preview.changes.every((change: any) => change.series === 'ΤΙΜ' && change.max_aa === 37 && change.proposed_next_aa === 38)).toBe(true);
  });

  it('reads Latin and Greek letters as one series, keeps series 0 apart and ignores numbers that are not numbers', async () => {
    await archived(1, 'credit', '5.2', 'PIS', '5');
    await archived(2, 'credit', '5.2', 'ΠΙΣ', 'AA-999');
    await archived(3, 'credit', '5.2', '0', '99');
    await app.as('admin');
    const preview = await app.value('select preview_legal_numbering_alignment()');
    expect(preview.changes.every((change: any) => change.series === 'ΠΙΣ' && change.document_count === 2 && change.proposed_next_aa === 6)).toBe(true);
    expect(preview.historical_series[0]).toMatchObject({ series: '0', max_aa: 99, is_no_series_namespace: true });
    await app.exec("update legal_numbering_sequences set next_aa = 50 where series = 'ΠΙΣ'");
    expect((await app.value('select preview_legal_numbering_alignment()')).changes).toEqual([]);
  });

  it('is only for administrators', async () => {
    await app.as('store');
    expect((await app.refused('select preview_legal_numbering_alignment()')).code).toBe('42501');
    expect(await app.rows('select id from legal_numbering_sequences')).toEqual([]);
  });

  it('has separate test and live series, including service invoices', async () => {
    expect(await app.rows("select environment, series from legal_numbering_sequences where aade_document_type = '2.1' order by 1"))
      .toEqual([{ environment: 'dev', series: 'ΤΠΥ' }, { environment: 'prod', series: 'ΤΠΥ' }]);
  });
});

describe('legal documents', () => {
  it('link an invoice or credit note only to a delivery note', async () => {
    await archived(1, 'invoice', '1.1');
    await archived(2, 'delivery_note', '9.3');
    await archived(3, 'invoice', '1.1');
    const link = 'update legal_documents set related_delivery_document_id = $1 where id = $2';
    await app.refused(link, [id(1), id(1)]);
    await app.refused(link, [id(3), id(1)]);
    await app.refused(link, [id(2), id(2)]);
    await app.rows(link, [id(2), id(1)]);
    await app.refused(link, [id(1), id(2)]);
  });

  it('accept every official archive type but nothing invented', async () => {
    await archived(1, 'invoice', '11.1');
    await archived(2, 'invoice', '17.6');
    expect((await app.refused(`insert into legal_documents(document_kind, aade_document_type) values ('invoice', '99.9')`)).code).toBe('23514');
    expect(await app.rows('select distinct order_link_mode mode, order_line_allocations allocations from legal_documents')).toEqual([{ mode: 'whole', allocations: [] }]);
    expect((await app.refused(`update legal_documents set order_link_mode = 'x'`)).code).toBe('23514');
    expect((await app.refused(`update legal_documents set order_line_allocations = '{}'`)).code).toBe('23514');
  });

  it('reserve SKU 000 and 001 for documents', async () => {
    expect(await app.rows("select sku from products where legal_only order by 1")).toEqual([{ sku: '000' }, { sku: '001' }]);
    expect((await app.refused("update products set legal_only = true where sku = 'RN001'")).code).toBe('23514');
    expect((await app.refused("update products set legal_only = false where sku = '000'")).code).toBe('23514');
  });

  it('let only administrators see and teach product matches, one per external code', async () => {
    const teach = "insert into legal_external_item_aliases(external_source, normalized_item_code, raw_item_code, product_sku) values ('aade', $1, $1, $2)";
    await app.as('store');
    expect((await app.refused(teach, ['A1', 'RN001'])).code).toBe('42501');
    await app.as('admin');
    await app.rows(teach, ['A1', 'RN001']);
    expect((await app.refused(teach, ['A1', 'RN001'])).code).toBe('23505');
    expect((await app.refused(teach, ['A2', 'NONE'])).code).toBe('23503');
    await app.as('store');
    expect(await app.rows('select * from legal_external_item_aliases')).toEqual([]);
  });
});
