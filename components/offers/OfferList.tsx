import ProductPhoto from '../products/ProductPhoto';
import { useMemo } from 'react';
import { ArrowRight, Ban, FileText, ImageIcon, Plus, Printer, Search, Trash2 } from 'lucide-react';
import type { Offer, OfferStatus, Product } from '../../types';
import { offerDaysLeft } from '../../features/orders/offerValidity';
import { formatCount, formatNumber } from '../../utils/numberFormat';
import { formatCurrency } from '../../utils/pricingEngine';
import OrderCustomerName from '../orders/OrderCustomerName';
import EmptyState from '../ui/EmptyState';
import { Button, IconButton, type Choice } from '../ui/kit';

const LABEL: Record<OfferStatus, string> = { Pending: 'Περιμένουν', Accepted: 'Έγιναν παραγγελία', Declined: 'Απορρίφθηκαν' };
const STATUSES = Object.keys(LABEL) as OfferStatus[];
const PHOTOS = 4;

export const offerStatusChoices = (offers: Offer[]): Choice<OfferStatus>[] => STATUSES.map((status) => ({
  value: status,
  label: LABEL[status],
  count: offers.filter((offer) => offer.status === status).length,
}));

interface Props {
  /** Όσες ταιριάζουν στην αναζήτηση, σε όποια κατάσταση κι αν βρίσκονται. */
  offers: Offer[];
  total: number;
  status: OfferStatus;
  onStatus: (status: OfferStatus) => void;
  products: Product[];
  onNew: () => void;
  onOpen: (offer: Offer) => void;
  onConvert: (offer: Offer) => void;
  onDecline: (offer: Offer) => void;
  onPrint: (offer: Offer) => void;
  onDelete: (offer: Offer) => void;
}

/** Τι προτείναμε, σε ποιον, και πόσο ισχύει ακόμη. */
export default function OfferList({ offers, total, status, onStatus, products, onNew, ...actions }: Props) {
  const images = useMemo(() => new Map(products.map((product) => [product.sku, product.image_url])), [products]);
  const rows = offers.filter((offer) => offer.status === status);

  if (total === 0) {
    return (
      <EmptyState
        icon={FileText}
        title="Καμία προσφορά ακόμη"
        hint="Διαλέξτε είδη και τιμή ασημιού, εκτυπώστε την προσφορά για τον πελάτη και, όταν τη δεχτεί, κάντε την παραγγελία με ένα πάτημα."
        action={<Button variant="primary" icon={Plus} onClick={onNew} className="max-lg:h-11">Πρώτη προσφορά</Button>}
      />
    );
  }
  if (rows.length === 0) {
    const elsewhere = STATUSES.find((other) => offers.some((offer) => offer.status === other));
    return (
      <EmptyState
        icon={offers.length < total ? Search : FileText}
        title={offers.length === 0 ? 'Δεν βρέθηκαν προσφορές.' : status === 'Pending' ? 'Καμία προσφορά δεν περιμένει απάντηση.' : 'Καμία προσφορά εδώ.'}
        action={elsewhere ? <Button onClick={() => onStatus(elsewhere)} className="max-lg:h-11">{LABEL[elsewhere]}</Button> : undefined}
      />
    );
  }
  return (
    <ul className="@container/offers divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white">
      {rows.map((offer) => <OfferRow key={offer.id} offer={offer} images={images} {...actions} />)}
    </ul>
  );
}

function Validity({ offer }: { offer: Offer }) {
  const left = offerDaysLeft(offer);
  if (offer.status !== 'Pending' || left === null) return null;
  const tone = left < 0 ? 'text-red-700' : left <= 3 ? 'text-amber-800' : 'text-slate-600';
  return (
    <span className={`text-sm font-medium ${tone}`}>
      {left < 0 ? `Έληξε πριν ${formatCount(-left, 'ημέρα', 'ημέρες')}` : left === 0 ? 'Λήγει σήμερα' : `Ισχύει ${formatCount(left, 'ημέρα', 'ημέρες')} ακόμη`}
    </span>
  );
}

function OfferRow({ offer, images, onOpen, onConvert, onDecline, onPrint, onDelete }: { offer: Offer; images: Map<string, string | null | undefined> } & Pick<Props, 'onOpen' | 'onConvert' | 'onDecline' | 'onPrint' | 'onDelete'>) {
  const pieces = offer.items.reduce((sum, item) => sum + (item.quantity || 0), 0);
  const photos = offer.items.slice(0, offer.items.length > PHOTOS ? PHOTOS - 1 : PHOTOS);
  const more = offer.items.length - photos.length;
  const pending = offer.status === 'Pending';
  return (
    <li
      onClick={(event) => { if (!(event.target as HTMLElement).closest('button')) onOpen(offer); }}
      className="grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 gap-y-3 px-4 py-4 transition-colors hover:bg-slate-50 @min-[56rem]/offers:grid-cols-[13.5rem_minmax(0,1fr)_11rem_8rem_18rem]"
    >
      <div className="col-span-2 flex gap-1.5 @min-[56rem]/offers:col-span-1">
        {photos.map((item, index) => {
          const image = item.product_details?.image_url || images.get(item.sku);
          return (
            <span key={index} className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-lg bg-slate-100">
              {image ? <ProductPhoto sku={item.sku} src={image} alt="" loading="lazy" className="h-full w-full object-cover" /> : <ImageIcon size={16} className="text-slate-300" />}
            </span>
          );
        })}
        {more > 0 && <span className="grid h-12 w-12 shrink-0 place-items-center rounded-lg bg-slate-100 text-sm font-semibold tabular-nums text-slate-600">+{formatNumber(more)}</span>}
      </div>
      <div className="min-w-0">
        <button type="button" onClick={() => onOpen(offer)} title="Άνοιγμα προσφοράς" className="block max-w-full truncate text-left text-base font-semibold text-slate-900 underline-offset-2 hover:underline">
          <OrderCustomerName order={offer} />
        </button>
        <p className="truncate text-xs text-slate-500">{new Date(offer.created_at).toLocaleDateString('el-GR')} · {formatNumber(pieces)} τεμ.{offer.customer_phone ? ` · ${offer.customer_phone}` : ''}</p>
      </div>
      <div className="row-start-3 @min-[56rem]/offers:row-start-auto empty:hidden"><Validity offer={offer} /></div>
      <p className="text-right text-lg font-semibold tabular-nums text-slate-900 @min-[56rem]/offers:col-start-4">{formatCurrency(offer.total_price)}</p>
      <div className="col-span-2 flex items-center justify-end gap-0.5 @min-[56rem]/offers:col-span-1 @min-[56rem]/offers:col-start-5">
        {pending && <Button size="sm" icon={ArrowRight} aria-label="Μετατροπή σε παραγγελία" onClick={() => onConvert(offer)} className="mr-auto max-lg:h-11 @min-[56rem]/offers:mr-1.5">Σε παραγγελία</Button>}
        <IconButton size="sm" icon={Printer} label="Εκτύπωση" onClick={() => onPrint(offer)} className="max-lg:h-11 max-lg:w-11" />
        {pending && <IconButton size="sm" icon={Ban} label="Απόρριψη" onClick={() => onDecline(offer)} className="max-lg:h-11 max-lg:w-11" />}
        <IconButton size="sm" danger icon={Trash2} label="Διαγραφή" onClick={() => onDelete(offer)} className="max-lg:h-11 max-lg:w-11" />
      </div>
    </li>
  );
}
