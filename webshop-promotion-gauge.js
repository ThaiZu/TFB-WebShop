// « Buy X, get Y » offers shown as a gauge. The browser only counts products: which
// products belong to an offer, and every discount, are confirmed by the quote API.
import { portionTypes } from './webshop-catalog-adapter.js';
import { portionFactors } from './webshop-stock.js';

export const optionKey = (id, portion) => `${Number(id)}-${portion == null ? 0 : Number(portion)}`;
const lineKey = line => optionKey(line.productId, line.id_product_portion);
const whole = value => Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : 0;

// « One whole cake in any portions, then a quarter » is counted in the offered portion: the part of
// a whole it stands for, or 0 when the offer is another one or gives several kinds of portions.
function offeredShare(item) {
  const types = new Set((item.reward_options || []).map(option => option.product_portion_type || 'WHOLE'));
  if (item.trigger?.quantity_unit !== 'PIECE_FRACTION' || item.trigger.any_portion !== true || types.size !== 1) return 0;
  const [type] = types;
  return type === 'WHOLE' ? 1 : portionFactors[portionTypes[type]?.[0]] || 0;
}

// Public suggestions may omit scope metadata. Never advertise an explicitly restricted
// offer as automatic. Voucher redemption and upcoming offers have their own flows.
export function automaticWebOffers(suggestions) {
  return (Array.isArray(suggestions) ? suggestions : []).filter(item => item
    && (item.activation_mode ?? 'AUTOMATIC') === 'AUTOMATIC'
    && ['BOTH', 'WEB_SHOP'].includes(item.sales_channel_scope ?? 'BOTH')
    && (item.status ?? 'ACTIVE') === 'ACTIVE' && item.is_active_now !== false);
}

// Offers the gauge can explain: a number of items, then the reward straight away.
// Everything else (sets, vouchers, minimum amounts) keeps its card.
export function gaugeCandidates(suggestions) {
  return automaticWebOffers(suggestions).flatMap(item => {
    const share = item.trigger?.quantity_unit === 'ITEM' ? null : offeredShare(item);
    const need = whole(share ? whole(item.trigger.quantity) / share : item.trigger?.quantity), gift = whole(item.reward?.quantity);
    if (item.promotion_type !== 'BUY_X_GET_Y' || share === 0 || item.reward?.delivery_mode === 'VOUCHER'
      || item.is_available === false || Number(item.minimum_receipt_gross || 0) > 0 || !need || !gift || need + gift > 30) return [];
    const pool = (item.reward_options || []).map(option => ({ key: optionKey(option.id_product, option.id_product_portion),
      id_product: Number(option.id_product), id_product_portion: option.id_product_portion ?? null, type: option.product_portion_type || null }));
    return pool.length ? [{ id: Number(item.id_promotion), name: item.name || '', free: item.reward.type === 'FREE', need, gift, size: need + gift, share, pool }] : [];
  });
}

// Complete sets of one product each. The API accepts them only when the product counts
// both as a bought and as an offered one; one refusal refuses the whole call.
export function proofLines(entries, context) {
  return entries.map(({ offer, option }) => ({ line: `gauge-${offer.id}-${option.key}`, productId: option.id_product, qty: offer.size,
    id_product_portion: option.id_product_portion, shopping_context: context, promotion_group: `gauge-${option.key}-${offer.id}`, promotion_id: offer.id }));
}

// A whole cake that is never offered itself (no such portion on sale), with one offered portion.
const wholeLines = (entries, context) => entries.flatMap(({ offer, product }) => [
  { id_product: product.id, id_product_portion: null, qty: offer.need * offer.share },
  { ...offer.pool[0], qty: offer.gift },
].map(({ id_product, id_product_portion, qty }, index) => ({ line: `gauge-${offer.id}-whole-${product.id}-${index}`, productId: id_product, qty,
  id_product_portion, shopping_context: context, promotion_group: `gauge-whole-${product.id}-${offer.id}`, promotion_id: offer.id })));

// `budget.spent` tells « not checked » from « refused » when the calls run out.
export async function acceptedEntries(entries, accepts, budget = { calls: 12 }) {
  if (!entries.length) return [];
  if (budget.calls <= 0) { budget.spent = true; return []; }
  budget.calls -= 1;
  if (await accepts(entries)) return entries;
  if (entries.length === 1) return [];
  const half = Math.ceil(entries.length / 2);
  return [...await acceptedEntries(entries.slice(0, half), accepts, budget), ...await acceptedEntries(entries.slice(half), accepts, budget)];
}

// The full check takes the live API several seconds: `onList` gets the offers as soon as they are listed,
// and the returned ones are what the API confirmed. `onSuggestions` gets the full answer, other kinds of offers included.
export async function loadGaugeOffers({ quote, seeds, products, context, onList = () => {}, onSuggestions = () => {} }) {
  let answer = null;
  for (const seed of seeds.slice(0, 3)) {
    const line = { line: 'gauge-list', productId: seed.id, qty: 1, id_product_portion: seed.id_product_portion ?? null, shopping_context: context };
    try { answer = await quote([line], line.line); break; } catch (error) { if (!error?.code) throw error; }
  }
  onSuggestions(automaticWebOffers(answer?.promotion_suggestions));
  const offers = gaugeCandidates(answer?.promotion_suggestions);
  const accepts = async (part, linesOf = proofLines) => {
    try { await quote(linesOf(part, context)); return true; }
    catch (error) { if (!error?.code) throw error; return false; }
  };
  const checks = offers.map(offer => ({ offer, entries: offer.pool
    .filter(option => products.some(product => Number(product.id) === option.id_product && !product.has_composition && !product.is_weighted))
    .map(option => ({ offer, option })) })).filter(check => check.entries.length);
  const withPool = (offer, entries) => ({ ...offer, pool: entries.map(entry => entry.option) });
  // Counted in portions, the other products of the same categories may count as bought.
  const withWhole = async offer => {
    if (!offer.share) return offer;
    const listed = new Set(offer.pool.map(option => option.id_product));
    const categories = new Set(products.filter(product => listed.has(Number(product.id))).map(product => product.cat));
    const others = products.filter(product => !listed.has(Number(product.id)) && product.cat != null && categories.has(product.cat) && !product.has_personalization && !product.has_composition && !product.is_weighted);
    const found = await acceptedEntries(others.map(product => ({ offer, product })), part => accepts(part, wholeLines)).catch(() => []);
    return { ...offer, whole: found.map(entry => Number(entry.product.id)) };
  };
  const listed = checks.map(check => withPool(check.offer, check.entries));
  onList(listed);
  // Usual case: one call confirms every offer.
  const checked = !checks.length || accepts(checks.flatMap(check => check.entries));
  const early = Promise.all(listed.map(withWhole));
  early.then(onList);
  if (await checked) return early;
  await early; // never after the corrected list
  // Otherwise each offer apart. One that cannot be fully checked keeps its usual card: a partial list would count wrong.
  let calls = 30;
  const confirmed = [];
  for (const { offer, entries } of checks) {
    const start = Math.min(12, calls), budget = { calls: start };
    const accepted = await acceptedEntries(entries, accepts, budget);
    calls -= start - budget.calls;
    if (accepted.length && !budget.spent) confirmed.push(await withWhole(withPool(offer, accepted)));
  }
  return confirmed;
}

const plain = line => !line.promotion_group && !line.composition_selection && !line.menu_selection && !line.bundleId && !line.bundleOfferId
  && (!line.personalization_selection || line.personalization_combines) && line.weight_grams == null;
const applications = (quote, id) => (quote?.applied_promotions || []).filter(item => item?.source === 'AUTOMATIC'
  && (id == null || Number(item.id_promotion) === id));

export function promotionSaving(quote, id = null) {
  const cents = applications(quote, id).reduce((sum, item) => sum + Math.round(Number(item.discount_total || 0) * 100), 0);
  return cents / 100;
}

// Counted in portions, any portion of a product of the offer counts; otherwise only the listed one.
export function offerCovers(offer, productId, id_product_portion) {
  return offer.share ? offer.pool.some(option => option.id_product === Number(productId)) || !!offer.whole?.includes(Number(productId))
    : offer.pool.some(option => option.key === optionKey(productId, id_product_portion));
}

// Bigger portions fill the bought part but are never the offered one, so units may stay over.
function countPortions(offer, lines) {
  const keys = new Set(offer.pool.map(option => option.key));
  let units = 0, offered = 0;
  for (const { line, qty } of lines) {
    if (keys.has(lineKey(line))) { units += qty; offered += qty; }
    else units += qty * (portionFactors[line.portion] ?? 1) / offer.share;
  }
  const sets = Math.min(Math.floor(units / offer.size), Math.floor(offered / offer.gift));
  return sets * offer.size + Math.min(Math.floor(units - sets * offer.size), offer.need + offered - sets * offer.gift);
}

// `keyOf` gives a basket line its quote key: units already used by another offer do not count twice.
export function countForOffer(offer, lines, quote = null, keyOf = null) {
  const used = {};
  if (keyOf) applications(quote).filter(item => Number(item.id_promotion) !== offer.id).forEach(item => {
    Object.entries(item.protected_line_quantities || {}).forEach(([key, quantity]) => { used[key] = (used[key] || 0) + Number(quantity || 0); });
  });
  const counted = (lines || []).flatMap((line, index) => plain(line) && offerCovers(offer, line.productId, line.id_product_portion)
    ? [{ line, qty: Math.max(0, Number(line.qty || 0) - (keyOf ? used[keyOf(line, index)] || 0 : 0)) }] : []);
  return offer.share ? countPortions(offer, counted) : counted.reduce((sum, { qty }) => sum + qty, 0);
}

export function gaugeState(offer, count, quote = null) {
  const applied = applications(quote, offer.id);
  const times = applied.reduce((sum, item) => sum + Number(item.applications_count || 1), 0);
  const limited = applied.some(({ promotion_snapshot: rule }) => rule?.is_repeatable === false
    || (Number(rule?.max_applications_per_transaction) > 0 && times >= Number(rule.max_applications_per_transaction)));
  const filled = count <= 0 ? 0 : limited ? offer.size : ((count - 1) % offer.size) + 1;
  return { filled, missing: offer.size - filled, saving: promotionSaving(quote, offer.id) };
}

// The basket shows one offer at a time: the unfinished one closest to its goal.
export function basketGauge(offers, lines, quote, keyOf) {
  return (offers || []).map(offer => ({ offer, ...gaugeState(offer, countForOffer(offer, lines, quote, keyOf), quote) }))
    .filter(item => item.filled > 0 && item.missing > 0)
    .sort((a, b) => b.filled / b.offer.size - a.filled / a.offer.size)[0] || null;
}

export function offerLabel(offer, t) {
  if (!offer.free) return offer.name.replace(/\s*!+\s*$/, '').trim();
  return t(`promotion.gauge.free${offer.gift > 1 ? 'Many' : 'One'}`, { need: offer.need, gift: offer.gift });
}
