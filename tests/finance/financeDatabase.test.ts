import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const admin = '30000000-0000-4000-8000-000000000001';
const seller = '30000000-0000-4000-8000-000000000002';
const party = '60000000-0000-4000-8000-000000000001';
let db: PGlite;

const migration = readFileSync('supabase/migrations/20261102120000_finance_module.sql', 'utf8');
const financeDdl = migration.slice(0, migration.indexOf('-- ─── Backup registry'));

async function as(uid: string, locked = false) {
    await db.exec(`RESET ROLE; SELECT set_config('test.uid','${uid}',false); SELECT set_config('test.locked','${locked}',false); SET ROLE authenticated`);
}

describe('finance module database', () => {
    beforeAll(async () => {
        db = new PGlite();
        await db.exec(`CREATE ROLE authenticated; CREATE ROLE anon; CREATE ROLE service_role;
          CREATE SCHEMA auth; CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('test.uid',true),'')::uuid $$;
          CREATE SCHEMA private;
          CREATE FUNCTION private.inspection_session_active() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT coalesce(NULLIF(current_setting('test.locked',true),'')::boolean,false) $$;
          CREATE TABLE profiles(id uuid PRIMARY KEY, role text, is_approved boolean);
          INSERT INTO profiles VALUES('${admin}','admin',true),('${seller}','seller',true);
          CREATE TABLE suppliers(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text);
          INSERT INTO suppliers VALUES('${party}','Καρφωτής Α');
          CREATE TABLE customers(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), full_name text);
          CREATE TABLE orders(id text PRIMARY KEY);
          CREATE TABLE legal_documents(id uuid PRIMARY KEY DEFAULT gen_random_uuid());
          GRANT USAGE ON SCHEMA public, auth, private TO authenticated, anon, service_role;
        `);
        await db.exec(financeDdl);
        await db.exec(readFileSync('supabase/migrations/20261102130000_finance_drop_dei_seed.sql', 'utf8'));
        await db.exec(readFileSync('supabase/migrations/20261102140000_supplier_identity_and_payroll.sql', 'utf8'));
    }, 60000);
    afterAll(async () => { await db?.close(); });

    it('seeds an editable category tree with the reference examples', async () => {
        await as(admin);
        const rows = (await db.query<{ name: string }>('SELECT name FROM finance_categories')).rows.map((r) => r.name);
        expect(rows).toEqual(expect.arrayContaining(['Λειτουργικά', 'Ρεύμα', 'Κινητό Αλέκου', 'Καρφωτής', 'Μέταλλο', 'Εξαρτήματα (STX)', 'Προμήθειες Πλασιέ']));
        expect(rows).not.toContain('ΔΕΗ');
        expect(rows).toEqual(expect.arrayContaining(['Μισθοδοσία', 'Μισθοί', 'Εισφορές ΕΦΚΑ', 'Δώρα & επιδόματα']));
        await db.exec(`INSERT INTO finance_categories(name) VALUES('Ενοίκιο')`);
    });

    it('hides every finance row from non-admins and during an inspection session', async () => {
        await as(seller);
        expect((await db.query('SELECT * FROM finance_categories')).rows).toEqual([]);
        await expect(db.exec(`INSERT INTO finance_categories(name) VALUES('x')`)).rejects.toThrow();
        await as(admin, true);
        expect((await db.query('SELECT * FROM finance_categories')).rows).toEqual([]);
        await expect(db.exec(`INSERT INTO finance_categories(name) VALUES('x')`)).rejects.toThrow();
    });

    it('derives expense status from payments', async () => {
        await as(admin);
        const category = (await db.query<{ id: string }>(`SELECT id FROM finance_categories WHERE name='Ρεύμα'`)).rows[0].id;
        const expense = (await db.query<{ id: string; status: string }>(
            `INSERT INTO finance_expenses(category_id, party_id, amount_net, amount_gross) VALUES($1,$2,100,124) RETURNING id, status`,
            [category, party],
        )).rows[0];
        expect(expense.status).toBe('unpaid');
        await db.query(`INSERT INTO finance_expense_payments(expense_id, party_id, amount) VALUES($1,$2,50)`, [expense.id, party]);
        expect((await db.query<any>('SELECT status, paid_amount FROM finance_expenses WHERE id=$1', [expense.id])).rows[0])
            .toEqual({ status: 'partial', paid_amount: '50.00' });
        await db.query(`INSERT INTO finance_expense_payments(expense_id, party_id, amount) VALUES($1,$2,74)`, [expense.id, party]);
        expect((await db.query<any>('SELECT status FROM finance_expenses WHERE id=$1', [expense.id])).rows[0].status).toBe('paid');
        await db.query(`DELETE FROM finance_expense_payments WHERE expense_id=$1 AND amount=74`, [expense.id]);
        expect((await db.query<any>('SELECT status FROM finance_expenses WHERE id=$1', [expense.id])).rows[0].status).toBe('partial');
    });

    it('rolls receipt lines back together on a late FK error; an acknowledged-late batch cannot be overwritten by a changed retry', async () => {
        await db.exec("RESET ROLE; INSERT INTO orders VALUES('receipt-A'),('receipt-B')");
        await as(admin);
        const first = '80000000-0000-4000-8000-000000000001', next = '80000000-0000-4000-8000-000000000002';
        const sql = 'INSERT INTO finance_receipts(id,order_id,billing,amount) VALUES($1,$2,$3,$4),($5,$6,$7,$8)';
        const list = async () => (await db.query('SELECT order_id,billing,amount FROM finance_receipts WHERE id IN ($1,$2) ORDER BY id', [first, next])).rows;
        await expect(db.query(sql, [first,'receipt-A','T',60, next,'missing','X',40])).rejects.toMatchObject({code: '23503'});
        expect(await list()).toEqual([]);
        await db.query(sql, [first,'receipt-A','T',60, next,'receipt-B','X',40]);
        await expect(db.query('INSERT INTO finance_receipts(id,order_id,billing,amount) VALUES($1,$2,$3,$4)', [first,'receipt-B','X',100])).rejects.toMatchObject({code: '23505'});
        expect(await list()).toEqual([{order_id:'receipt-A',billing:'T',amount:'60.00'}, {order_id:'receipt-B',billing:'X',amount:'40.00'}]);
    });

    it('rolls back payment and balance updates together; changing to an advance after a lost reply cannot add cash', async () => {
        await as(admin);
        const category = (await db.query<{ id: string }>("SELECT id FROM finance_categories WHERE name='Ρεύμα'")).rows[0].id;
        const expense = (await db.query<{id:string}>('INSERT INTO finance_expenses(category_id,party_id,amount_net,amount_gross) VALUES($1,$2,100,100) RETURNING id',[category,party])).rows[0].id;
        const anchor = '80000000-0000-4000-8000-000000000011';
        const stmt = 'INSERT INTO finance_expense_payments(id,expense_id,party_id,amount) VALUES($1,$2,$3,60),(gen_random_uuid(),NULL,$3,$4)';
        const balance = async () => (await db.query('SELECT status,paid_amount FROM finance_expenses WHERE id=$1',[expense])).rows[0];
        await expect(db.query(stmt,[anchor,expense,party,-40])).rejects.toMatchObject({code: '23514'});
        expect(await balance()).toEqual({status:'unpaid',paid_amount:'0.00'});
        expect((await db.query('SELECT id FROM finance_expense_payments WHERE id=$1',[anchor])).rows).toEqual([]);
        await db.query(stmt,[anchor,expense,party,40]);
        const before = (await db.query('SELECT id,amount FROM finance_expense_payments ORDER BY id')).rows;
        await expect(db.query('INSERT INTO finance_expense_payments(id,party_id,amount) VALUES($1,$2,100)',[anchor,party])).rejects.toMatchObject({code:'23505'});
        expect((await db.query('SELECT id,amount FROM finance_expense_payments ORDER BY id')).rows).toEqual(before);
        expect(await balance()).toEqual({status:'partial',paid_amount:'60.00'});
    });

    it('confirms a worker statement once and stamps its assignments', async () => {
        await as(admin);
        const category = (await db.query<{ id: string }>(`SELECT id FROM finance_categories WHERE name='Καρφωτής'`)).rows[0].id;
        const assignment = (await db.query<{ id: string }>(
            `INSERT INTO production_stage_assignments(batch_id, stage, party_id, quantity) VALUES('B1','Setting',$1,10) RETURNING id`, [party],
        )).rows[0].id;
        const statement = (await db.query<{ id: string }>(
            `INSERT INTO finance_worker_statements(party_id, lines, total) VALUES($1,$2,18) RETURNING id`,
            [party, JSON.stringify([{ assignment_id: assignment, amount: 18 }])],
        )).rows[0].id;
        const first = (await db.query<{ id: string }>('SELECT finance_confirm_worker_statement_v1($1,$2) id', [statement, category])).rows[0].id;
        const second = (await db.query<{ id: string }>('SELECT finance_confirm_worker_statement_v1($1,$2) id', [statement, category])).rows[0].id;
        expect(second).toBe(first);
        expect((await db.query('SELECT * FROM finance_expenses WHERE source_kind=$1', ['worker_statement'])).rows).toHaveLength(1);
        expect((await db.query<any>('SELECT statement_id FROM production_stage_assignments WHERE id=$1', [assignment])).rows[0].statement_id).toBe(statement);
        await as(seller);
        await expect(db.query('SELECT finance_confirm_worker_statement_v1($1,$2)', [statement, category])).rejects.toThrow();
    });
});
