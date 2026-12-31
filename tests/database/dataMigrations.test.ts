import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { customerPhoneCases } from '../customers/customerPhoneCases';

/** Migrations that correct existing rows: each runs on the rows it was written for, in one shared database. */
let db: PGlite;
const migration = (file: string) => db.exec(readFileSync(`supabase/migrations/${file}.sql`, 'utf8'));
const rows = async (sql: string, params: unknown[] = []) => (await db.query<any>(sql, params)).rows;

beforeAll(async () => { db = new PGlite(); await db.waitReady; }, 60_000);
beforeEach(async () => { await db.exec('drop schema public cascade; create schema public; drop schema if exists private cascade; create schema private;'); });
afterAll(async () => { await db?.close(); });

describe('customer tax identity', () => {
  it('repairs only the shared retail customer and refuses taxpayer data on it', async () => {
    const retail = '00000000-0000-0000-0000-000000000003';
    const actual = '16daf819-a981-402f-be14-5fc23586844f';
    await db.exec(`create table customers (id uuid primary key, vat_number text, profession text, tax_office text);
      insert into customers values ('${retail}', '124471700', 'stale', 'stale'), ('${actual}', '124471700', 'business', 'office');`);
    await migration('20261015101227_protect_retail_customer_tax_identity');
    expect(await rows('select * from customers where id=$1', [retail])).toEqual([{ id: retail, vat_number: null, profession: null, tax_office: null }]);
    expect(await rows('select vat_number,profession,tax_office from customers where id=$1', [actual])).toEqual([{ vat_number: '124471700', profession: 'business', tax_office: 'office' }]);
    for (const field of ['vat_number', 'profession', 'tax_office']) {
      await expect(db.query(`update customers set ${field}='invalid' where id=$1`, [retail])).rejects.toThrow('customers_retail_has_no_tax_identity');
    }
    await db.query("update customers set vat_number='' where id=$1", [retail]);
  });
});

describe('customer mobile and landline', () => {
  it('splits old numbers without losing text, and keeps old and new clients in step', async () => {
    await db.exec('create table customers(id int primary key, phone text, country text);');
    for (const [id, row] of customerPhoneCases.entries()) await db.query('insert into customers values ($1,$2,$3)', [id, row[0], row[1]]);
    await migration('20261015083228_customer_mobile_landline');
    expect((await rows('select phone, mobile_phone, landline_phone, phone_unclassified from customers order by id')).map((row) => Object.values(row)))
      .toEqual(customerPhoneCases.map(([phone, , mobile, landline, unknown]) => [phone, mobile, landline, unknown]));
    await db.exec("update customers set mobile_phone='',landline_phone='2105555555' where id=0");
    expect(await rows('select phone from customers where id=0')).toEqual([{ phone: '2105555555' }]);
    await db.exec("update customers set phone='6999999999' where id=0");
    expect(await rows('select mobile_phone,landline_phone from customers where id=0')).toEqual([{ mobile_phone: '6999999999', landline_phone: '' }]);
    await db.exec("insert into customers(id,country,mobile_phone,landline_phone) values (99,'GR','6912345678','2101234567')");
    expect(await rows('select phone from customers where id=99')).toEqual([{ phone: '6912345678 / 2101234567' }]);
  });
});

describe('product weights and casting', () => {
  it('refuses a zero total weight and a negative material weight', async () => {
    await db.exec('create table products (sku text primary key); create table materials (id text primary key);');
    await migration('20260921083736_add_invoice_total_weight');
    await db.exec("insert into products (sku, invoice_total_weight_g) values ('A1', 5.5), ('A2', null); insert into materials (id, unit_weight_g) values ('M1', 0), ('M2', null);");
    await expect(db.exec("insert into products (sku, invoice_total_weight_g) values ('BAD', 0)")).rejects.toThrow();
    await expect(db.exec("insert into materials (id, unit_weight_g) values ('BAD', -0.1)")).rejects.toThrow();
  });

  it('marks only weightless finished products as made without casting', async () => {
    await db.exec(`create table products (sku text primary key, weight_g numeric, secondary_weight_g numeric, is_component boolean not null default false);
      insert into products values ('ASM1', 0, 0, false), ('CAST1', 2.4, 0, false), ('STX1', 0, 0, true), ('SEC1', 0, 1.2, false);`);
    await migration('20260922120000_add_product_skip_casting');
    await db.exec("insert into products (sku) values ('NEW1')");
    expect(await rows('select sku from products where skip_casting')).toEqual([{ sku: 'ASM1' }]);
    expect(await rows('select sku from products where skip_casting is null')).toEqual([]);
  });
});

describe('accessory categories', () => {
  const correction = readFileSync('supabase/data/accessory_categories.sql', 'utf8');
  const seed = `create table products (sku text primary key, category text, description text, legal_only boolean default false, is_component boolean default false, selling_price numeric, stock_qty integer);
    insert into products values ('KD0155','Έξτρα',null,false,false,12,7), ('KD0255','Έξτρα','Περιγραφή χρήστη',false,false,15,8), ('KOU8','Έξτρα',null,false,false,2,9), ('000','Υπηρεσίες','Μεταφορικά',true,false,6,0), ('001','Επισκευή','Επισκευή Κοσμημάτων',true,false,1,0), ('STX134','Εξάρτημα (STX)','Καδένα 150',false,true,0,3);`;

  it('can run twice, and leaves prices, stock, written descriptions, legal rows and STX parts alone', async () => {
    await db.exec(seed);
    const untouched = "select * from products where sku in ('000','001','STX134') order by sku";
    const before = await rows(untouched);
    await db.exec(correction);
    await db.exec(correction);
    expect(await rows(untouched)).toEqual(before);
    expect(await rows("select sku,category,description,selling_price,stock_qty from products where sku like 'KD%' or sku='KOU8' order by sku")).toEqual([
      { sku: 'KD0155', category: 'Καδένα', description: 'Καδένα', selling_price: '12', stock_qty: 7 },
      { sku: 'KD0255', category: 'Καδένα', description: 'Περιγραφή χρήστη', selling_price: '15', stock_qty: 8 },
      { sku: 'KOU8', category: 'Κούμπωμα', description: 'Κούμπωμα', selling_price: '2', stock_qty: 9 },
    ]);
  });

  it('changes nothing when one target no longer has the expected category', async () => {
    await db.exec(seed);
    await db.exec("update products set category='Νέα κατηγορία' where sku='KOU8'");
    const before = await rows('select * from products order by sku');
    await expect(db.exec(correction)).rejects.toThrow('Accessory classification changed');
    await db.exec('rollback');
    expect(await rows('select * from products order by sku')).toEqual(before);
  });
});
