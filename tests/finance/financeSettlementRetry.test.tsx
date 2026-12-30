// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ReceiptFlow from '../../components/finance/ReceiptFlow';
import PaymentModal from '../../components/finance/PaymentModal';
import { financeRepository } from '../../features/finance/repository';
import type { FinanceReceipt } from '../../features/finance/types';

const mocks = vi.hoisted(() => ({ insert: vi.fn(), from: vi.fn(), toast: vi.fn() }));
vi.mock('../../lib/supabase', () => ({ isLocalMode: false, supabase: { from: mocks.from } }));
vi.mock('../../components/UIProvider', () => ({ useUI: () => ({ showToast: mocks.toast }) }));
vi.mock('../../hooks/useRestartBlocker', () => ({ useRestartDraft: () => ({dirty: false}) }));
vi.mock('../../hooks/api/useFinance', () => ({useFinanceMutation: (fn: () => Promise<void>) => ({mutateAsync: fn, isPending: false})}));

const next = () => fireEvent.click(screen.getByRole('button',{name: /Συνέχεια/}));
const save = () => fireEvent.click(screen.getByRole('button',{name: /Αποθήκευση/}));
const back = () => fireEvent.click(screen.getByRole('button',{name: /Πίσω/}));
const change = (el: HTMLElement, value: string) => fireEvent.change(el,{target:{value}});
beforeEach(() => {
  vi.resetAllMocks();
  mocks.from.mockReturnValue({insert:mocks.insert});
});
afterEach(cleanup);

describe('issuing one append-only finance request per settlement', () => {
  it('receipts: a changed split retries from the same first ID after a lost acknowledgement', async () => {
    const close = vi.fn();
    const income = {order:{id:'A',created_at:'2026-01-01'},customerId:'customer',customerName:'Client',split:{tPercent:60},outstanding:{T:60,X:40},remaining:{T:60,X:40}} as any;
    mocks.insert.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce({status:409,error:{code:'23505'}});
    render(<ReceiptFlow income={income} onClose={close}/>);
    next(); save();
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.stringContaining('ίδια φόρμα'),'error'));
    const first = mocks.insert.mock.calls[0][0];
    expect(first.map((r:FinanceReceipt) => [r.order_id,r.amount,r.billing,r.legal_document_id])).toEqual([['A',60,'T',null],['A',40,'X',null]]);
    back();
    const inputs = screen.getAllByRole('textbox');
    change(inputs[1],'0'); change(inputs[2],'100');
    next(); save();
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.stringContaining('Δεν γράφτηκε κάτι νέο'),'error'));
    expect(close).not.toHaveBeenCalled();
    expect(mocks.insert).toHaveBeenCalledTimes(2);
    expect(mocks.insert.mock.calls[1][0]).toEqual([expect.objectContaining({id:first[0].id,amount:100,billing:'X'})]);
    expect(mocks.from.mock.calls).toEqual([['finance_receipts'],['finance_receipts']]);
  });
  it('payments: after a rejected batch, changing bills to an advance still uses the original operation anchor', async () => {
    const close = vi.fn();
    const open = [60,40].map((amount,i) => ({open:amount,dueDate:'2025-01-01',expense:{id:String(i),description:'bill'+i,billing:i?'X':'T'}})) as any;
    mocks.insert.mockResolvedValueOnce({status:409,error:{code:'23503'}}).mockResolvedValueOnce({status:201,error:null});
    render(<PaymentModal target={{name:'Supplier',partyId:'party',open}} onClose={close}/>);
    next(); save();
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.any(String),'error'));
    const first = mocks.insert.mock.calls[0][0];
    expect(first.map((r:any) => [r.expense_id,r.amount,r.billing])).toEqual([['0',60,'T'],['1',40,'X']]);
    back(); for(const box of screen.getAllByRole('checkbox')) fireEvent.click(box);
    change(screen.getByLabelText('Ποσό που δώσατε'),'100');
    next(); save();
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(mocks.from.mock.calls).toEqual([['finance_expense_payments'],['finance_expense_payments']]);
    expect(mocks.insert.mock.calls[1][0]).toEqual([expect.objectContaining({id:first[0].id,expense_id:null,party_id:'party',amount:100})]);
  });
  it('never sends an empty or incomplete allocation', async () => {
    await expect(financeRepository.saveReceiptBatch([],100)).rejects.toThrow('άθροισμα');
    await expect(financeRepository.saveReceiptBatch([{id:'first',amount:60} as FinanceReceipt],100)).rejects.toThrow('άθροισμα');
    expect(mocks.from).not.toHaveBeenCalled();
  });
});
