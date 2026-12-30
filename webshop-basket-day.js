import { availablePortions, basketProductUnits } from './webshop-stock.js';

// Lines of the basket that the shop does not sell on the newly chosen day. A product
// never seen on sale by itself (sold only inside a menu) is left to the quote.
export function linesUnavailableOn(basket, products, known) {
  const byId = new Map(products.map(product => [String(product.id), product]));
  return basket.filter(line => {
    // A configured tray takes deliberate work. Keep it editable when the date
    // changes and let the server quote block checkout if a choice is unavailable.
    if (line.composition_selection) return false;
    const product = byId.get(String(line.productId));
    return product ? availablePortions(product.availability, line.portion) === 0 : known.has(String(line.productId));
  });
}

// Sentences shown after a change of day, or null when there is nothing to say.
export function basketDayMessage(removed, kept, products, t, lang) {
  const byId = new Map(products.map(product => [String(product.id), product]));
  const short = kept.filter(line => {
    const free = availablePortions(byId.get(String(line.productId))?.availability, 'entier');
    return free !== null && basketProductUnits(kept, line.productId) > free;
  });
  const list = lines => new Intl.ListFormat(lang, { type: 'conjunction' }).format([...new Set(lines.map(line => line.name))]);
  const left = kept.reduce((sum, line) => sum + (Number(line.qty) || 0), 0);
  const text = [];
  if (removed.length) {
    text.push(t(new Set(removed.map(line => line.name)).size === 1 ? 'cart.day.removedOne' : 'cart.day.removedMany', { names: list(removed) }));
    // An offer goes as a whole, even when only one of its products is missing.
    if (removed.some(line => line.promotion_group)) text.push(t('cart.day.offer'));
    text.push(left === 0 ? t('cart.day.empty') : left === 1 ? t('cart.day.keptOne') : t('cart.day.kept', { count: left }));
  }
  if (short.length) text.push(t('cart.day.short', { names: list(short) }));
  return text.length ? text : null;
}
