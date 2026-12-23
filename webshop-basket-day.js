import { availablePortions } from './webshop-stock.js';

// Lines of the basket that the shop does not sell on the newly chosen day. A line that was
// not in the previous catalogue either (sold only inside a menu) is left to the quote.
export function linesUnavailableOn(basket, products, before) {
  const known = new Set(before.map(String));
  const byId = new Map(products.map(product => [String(product.id), product]));
  return basket.filter(line => {
    const product = byId.get(String(line.productId));
    return product ? availablePortions(product.availability, line.portion) === 0 : known.has(String(line.productId));
  });
}

// Message shown after a change of day, or null when nothing was taken out.
export function basketDayMessage(removed, kept, t, lang) {
  const names = [...new Set(removed.map(line => line.name))];
  if (!names.length) return null;
  const list = new Intl.ListFormat(lang, { type: 'conjunction' }).format(names);
  const left = kept.reduce((sum, line) => sum + (Number(line.qty) || 0), 0);
  return t(names.length === 1 ? 'cart.day.removedOne' : 'cart.day.removedMany', { names: list })
    + ' ' + (left === 0 ? t('cart.day.empty') : left === 1 ? t('cart.day.keptOne') : t('cart.day.kept', { count: left }));
}
