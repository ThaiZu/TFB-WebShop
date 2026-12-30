import { isMenuUnavailable } from './webshop-menu-availability.js';

// Why the basket cannot be ordered as it is, for the foot of the checkout. A refusal carries a
// server code and stays the same until the basket changes; anything else is worth another try.
export function quoteProblem(quoteState) {
  const { status, error } = quoteState;
  if (status === 'error' && quoteState.retryable) return { text: 'error.quote', retry: true };
  if (isMenuUnavailable(error)) return { text: 'menu.dateUnavailable' };
  if (status === 'voucherError' || (status === 'error' && (error === 'WEBSHOP_PROMOTION_SELECTION_CONFLICT' || /^[A-Z_]*VOUCHER/.test(error)))) return { text: error, voucher: true };
  if (status !== 'error') return null;
  return { text: error, retry: !/^[A-Z]+_[A-Z_]+$/.test(error) };
}
