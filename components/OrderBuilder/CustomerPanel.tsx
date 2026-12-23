import RetailClientField from '../orders/RetailClientField';
import React from 'react';
import { Plus, X, Percent, Check, Store, Warehouse, Search } from 'lucide-react';
import InternalOrderNotice from '../orders/InternalOrderNotice';
import { VatRegime } from '../../types';
import { useOrderState } from '../../hooks/useOrderState';
import { getTagColor } from '../../features/orders/tagColors';
import { useTagColorOverrides } from '../../hooks/api/useTagColorOverrides';
import { SellerPicker } from './SellerPicker';
import OrderBillingPicker from '../finance/OrderBillingPicker';
import OrderTerritoryAlert from '../customers/OrderTerritoryAlert';
import OrderPriceModeToggle from './OrderPriceModeToggle';
import { Button, Field, IconButton, INPUT } from '../ui/kit';

interface Props {
    orderState: ReturnType<typeof useOrderState>;
    className?: string;
}

const SECTION_TITLE = 'mb-3 text-sm font-semibold text-slate-900';

/** Who the order is for. */
export const CustomerPanel: React.FC<Props> = ({ orderState, className = '' }) => {
    const { state, setters, actions } = orderState;
    const { overrides: tagColorOverrides } = useTagColorOverrides();

    return (
        <section className={`@container relative z-30 p-5 ${className}`} aria-label="Στοιχεία πελάτη">
            <h3 className={SECTION_TITLE}>Πελάτης</h3>
            <div className="space-y-3">
                {state.isRetailCustomer ? <RetailClientField
                    value={state.retailClientLabel} onChange={setters.setRetailClientLabel}
                    onChangeCustomer={() => { setters.setSelectedCustomerId(null); setters.setCustomerName(''); setters.setCustomerSearch(''); setters.setRetailClientLabel(''); setters.setCustomerPhone(''); }}
                /> : <>
                    <div className="flex flex-col gap-2 @lg:flex-row">
                        {/* Customer name with autocomplete */}
                        <div className="relative min-w-0 flex-1">
                            <Search size={16} className={`pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 ${state.selectedCustomerId ? 'text-laurel-600' : 'text-slate-400'}`} aria-hidden />
                            <input
                                className={`h-10 pl-9 pr-9 font-semibold placeholder:font-normal ${INPUT} ${state.selectedCustomerId ? 'border-laurel-300! bg-laurel-50!' : ''}`}
                                placeholder="Αναζήτηση πελάτη..."
                                aria-label="Ονοματεπώνυμο πελάτη"
                                value={state.customerName}
                                onChange={e => {
                                    setters.setCustomerName(e.target.value);
                                    setters.setCustomerSearch(e.target.value);
                                    setters.setShowCustomerResults(true);
                                    setters.setSelectedCustomerId(null);
                                }}
                                onFocus={() => setters.setShowCustomerResults(true)}
                                onBlur={() => setters.setShowCustomerResults(false)}
                                onKeyDown={e => {
                                    if (e.key === 'Escape') setters.setShowCustomerResults(false);
                                    if (e.key === 'Enter' && state.showCustomerResults && !state.selectedCustomerId && state.filteredCustomers.length > 0) {
                                        e.preventDefault();
                                        actions.handleSelectCustomer(state.filteredCustomers[0]);
                                        setters.setShowCustomerResults(false);
                                    }
                                }}
                                autoComplete="off"
                            />
                            {state.selectedCustomerId && <Check size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-laurel-600" aria-hidden />}

                            {state.showCustomerResults && state.customerSearch && !state.selectedCustomerId && state.filteredCustomers.length > 0 && (
                                <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-60 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
                                    {state.filteredCustomers.map(c => (
                                        <div
                                            key={c.id}
                                            // mousedown keeps the input from blurring (and closing the list) before the pick lands
                                            onMouseDown={e => { e.preventDefault(); actions.handleSelectCustomer(c); setters.setShowCustomerResults(false); }}
                                            className="cursor-pointer truncate px-3 py-2.5 text-sm font-medium text-slate-900 hover:bg-slate-50"
                                        >
                                            {c.full_name}
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                        {!state.isInternalCustomer && (
                            <div className="flex gap-2">
                                <Button icon={Store} onClick={actions.handleUseRetailCustomer} title="Χρήση πελάτη λιανικής" className="flex-1 px-3!">Λιανική</Button>
                                {!state.isSeller && (
                                    <Button icon={Warehouse} onClick={actions.handleUseInternalCustomer} title="Παραγγελία για δικό μας απόθεμα — δεν μετράει στις πωλήσεις" className="flex-1 px-3!">Εσωτερική</Button>
                                )}
                            </div>
                        )}
                    </div>
                    {state.isInternalCustomer && <InternalOrderNotice />}
                </>}

                {!state.isRetailCustomer && (
                    <OrderTerritoryAlert customerId={state.selectedCustomerId} skus={state.selectedItems.map(item => item.sku)} />
                )}

                <div className="grid gap-3 @lg:grid-cols-2">
                    <Field label="Τηλέφωνο">
                        <input
                            type="tel"
                            className={`h-10 tabular-nums ${INPUT}`}
                            placeholder="—"
                            value={state.customerPhone}
                            onChange={e => setters.setCustomerPhone(e.target.value)}
                        />
                    </Field>
                    <div>
                        <span className="mb-1.5 block text-xs font-semibold text-slate-600">Ετικέτες</span>
                        <div className="flex gap-2">
                            <input
                                className={`h-10 min-w-0 flex-1 ${INPUT}`}
                                aria-label="Νέα ετικέτα"
                                placeholder="π.χ. Έκθεση A..."
                                value={state.tagInput}
                                onChange={e => setters.setTagInput(e.target.value)}
                                onKeyDown={e => e.key === 'Enter' && actions.handleAddTag()}
                            />
                            <IconButton icon={Plus} label="Προσθήκη ετικέτας" bordered onClick={actions.handleAddTag} disabled={!state.tagInput.trim()} />
                        </div>
                        {state.tags.length > 0 && (
                            <div className="mt-2 flex flex-wrap gap-1.5">
                                {state.tags.map(t => {
                                    const c = getTagColor(t, tagColorOverrides);
                                    return (
                                        <span key={t} className={`inline-flex h-6 items-center gap-1 rounded-md pl-2 pr-0.5 text-xs font-medium ${c.bg} ${c.text}`}>
                                            {t}
                                            <button type="button" onClick={() => actions.removeTag(t)} className="grid h-5 w-5 place-items-center rounded transition-colors hover:bg-red-100 hover:text-red-700" aria-label={`Αφαίρεση ${t}`}>
                                                <X size={12} aria-hidden />
                                            </button>
                                        </span>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </section>
    );
};

/** On what terms: discount, VAT, prices, seller, billing, notes. */
export const OrderTermsPanel: React.FC<Props> = ({ orderState, className = '' }) => {
    const { state, setters, actions } = orderState;

    return (
        <section className={`@container relative z-20 p-5 ${className}`} aria-label="Εμπορικοί όροι">
            <div className="mb-3 flex items-center justify-between gap-3">
                <h3 className="text-sm font-semibold text-slate-900">Όροι</h3>
                <OrderPriceModeToggle value={state.priceMode} onChange={actions.handlePriceModeChange} />
            </div>
            <div className="grid items-start gap-3 @lg:grid-cols-2">
                <div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-2">
                    <Field label="Έκπτωση">
                        <span className="relative block">
                            <input
                                type="number" min="0" max="100"
                                value={state.discountPercent}
                                onChange={e => setters.setDiscountPercent(parseFloat(e.target.value) || 0)}
                                onFocus={e => e.target.select()}
                                className={`h-10 pr-8 font-semibold tabular-nums ${INPUT} ${state.discountPercent > 0 ? 'border-amber-300! bg-amber-50! text-amber-900!' : ''}`}
                            />
                            <Percent size={14} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden />
                        </span>
                    </Field>
                    <Field label="Καθεστώς ΦΠΑ">
                        <select
                            value={state.vatRate}
                            onChange={e => setters.setVatRate(parseFloat(e.target.value))}
                            className={`h-10 cursor-pointer font-medium ${INPUT}`}
                        >
                            <option value={VatRegime.Standard}>24% Κανονικό</option>
                            <option value={VatRegime.Reduced}>17% Μειωμένο</option>
                            <option value={VatRegime.Zero}>0% Μηδενικό</option>
                        </select>
                    </Field>
                </div>
                {!state.isSeller && (
                    <SellerPicker
                        selectedSellerId={state.selectedSellerId}
                        selectedSellerName={state.selectedSellerName}
                        commissionPercent={state.sellerCommissionPercent}
                        onSellerChange={(id, name) => {
                            setters.setSelectedSellerId(id);
                            setters.setSelectedSellerName(name);
                        }}
                        onCommissionChange={setters.setSellerCommissionPercent}
                    />
                )}
                {!state.isSeller && (
                    <div className="empty:hidden">
                        <OrderBillingPicker
                            orderId={state.orderId}
                            customerId={state.selectedCustomerId}
                            value={state.financeSplit}
                            onChange={setters.setFinanceSplit}
                        />
                    </div>
                )}
                <Field label="Σημειώσεις παραγγελίας">
                    <textarea
                        value={state.orderNotes}
                        onChange={e => setters.setOrderNotes(e.target.value)}
                        rows={3}
                        className={`max-h-64 min-h-18 resize-y ${INPUT}`}
                        placeholder="Ειδικές οδηγίες..."
                    />
                </Field>
            </div>
        </section>
    );
};
