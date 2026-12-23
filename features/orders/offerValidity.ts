import { DEFAULT_OFFER_VALIDITY_DAYS } from '../../constants';
import type { Offer } from '../../types';

const DAY = 86_400_000;
const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

/** Ημέρες ισχύος που απομένουν (0 = λήγει σήμερα). `null` όταν η ισχύς δεν γράφεται στην προσφορά. */
export function offerDaysLeft(offer: Pick<Offer, 'created_at' | 'hide_offer_validity_in_pdf' | 'offer_validity_days'>, now = new Date()): number | null {
  if (offer.hide_offer_validity_in_pdf) return null;
  const created = new Date(offer.created_at);
  if (Number.isNaN(created.getTime())) return null;
  const days = offer.offer_validity_days && offer.offer_validity_days > 0 ? Math.floor(offer.offer_validity_days) : DEFAULT_OFFER_VALIDITY_DAYS;
  return days - Math.round((startOfDay(now) - startOfDay(created)) / DAY);
}
