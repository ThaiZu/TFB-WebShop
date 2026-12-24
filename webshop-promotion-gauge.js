// « Buy X, get Y » offers shown as a gauge. The browser only counts products: which
// products belong to an offer, and every discount, are confirmed by the quote API.
export const optionKey = (id, portion) => `${Number(id)}-${portion == null ? 0 : Number(portion)}`;
const lineKey = line => optionKey(line.productId, line.id_product_portion);
const whole = value => Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : 0;

// Offers the gauge can explain: a number of items, then the reward straight away.
// Everything else (sets, fractions of a cake, vouchers, minimum amounts) keeps its card.
export function gaugeCandidates(suggestions) {
  return (Array.isArray(suggestions) ? suggestions : []).flatMap(item => {
    const need = whole(item.trigger?.quantity), gift = whole(item.reward?.quantity);
    if (item.promotion_type !== 'BUY_X_GET_Y' || item.trigger?.quantity_unit !== 'ITEM' || item.reward?.delivery_mode === 'VOUCHER'
      || item.is_available === false || Number(item.minimum_receipt_gross || 0) > 0 || !need || !gift || need + gift > 30) return [];
    const pool = (item.reward_options || []).map(option => ({ key: optionKey(option.id_product, option.id_product_portion),
      id_product: Number(option.id_product), id_product_portion: option.id_product_portion ?? null, type: option.product_portion_type || null }));
    return pool.length ? [{ id: Number(item.id_promotion), name: item.name || '', free: item.reward.type === 'FREE', need, gift, size: need + gift, pool }] : [];
  });
}

// Complete sets of one product each. The API accepts them only when the product counts
// both as a bought and as an offered one; one refusal refuses the whole call.
export function proofLines(entries, context) {
  return entries.map(({ offer, option }) => ({ line: `gauge-${offer.id}-${option.key}`, productId: option.id_product, qty: offer.size,
    id_product_portion: option.id_product_portion, shopping_context: context, promotion_group: `gauge-${option.key}-${offer.id}`, promotion_id: offer.id }));
}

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

export async function loadGaugeOffers({ quote, seeds, products, context }) {
  let answer = null;
  for (const seed of seeds.slice(0, 3)) {
    const line = { line: 'gauge-list', productId: seed.id, qty: 1, id_product_portion: seed.id_product_portion ?? null, shopping_context: context };
    try { answer = await quote([line], line.line); break; } catch (error) { if (!error?.code) throw error; }
  }
  const offers = gaugeCandidates(answer?.promotion_suggestions);
  const accepts = async part => {
    try { await quote(proofLines(part, context)); return true; }
    catch (error) { if (!error?.code) throw error; return false; }
  };
  const checks = offers.map(offer => ({ offer, entries: offer.pool
    .filter(option => products.some(product => Number(product.id) === option.id_product && !product.has_personalization && !product.is_weighted))
    .map(option => ({ offer, option })) })).filter(check => check.entries.length);
  const withPool = (offer, entries) => ({ ...offer, pool: entries.map(entry => entry.option) });
  // Usual case: one call confirms every offer.
  if (!checks.length || await accepts(checks.flatMap(check => check.entries))) return checks.map(check => withPool(check.offer, check.entries));
  // Otherwise each offer apart. One that cannot be fully checked keeps its usual card: a partial list would count wrong.
  let calls = 30;
  const confirmed = [];
  for (const { offer, entries } of checks) {
    const start = Math.min(12, calls), budget = { calls: start };
    const accepted = await acceptedEntries(entries, accepts, budget);
    calls -= start - budget.calls;
    if (accepted.length && !budget.spent) confirmed.push(withPool(offer, accepted));
  }
  return confirmed;
}

const plain = line => !line.promotion_group && !line.menu_selection && !line.bundleId && !line.bundleOfferId
  && !line.personalization_selection && line.weight_grams == null;
const applications = (quote, id) => (quote?.applied_promotions || []).filter(item => item?.source === 'AUTOMATIC'
  && (id == null || Number(item.id_promotion) === id));

export function promotionSaving(quote, id = null) {
  const cents = applications(quote, id).reduce((sum, item) => sum + Math.round(Number(item.discount_total || 0) * 100), 0);
  return cents / 100;
}

// `keyOf` gives a basket line its quote key: units already used by another offer do not count twice.
export function countForOffer(offer, lines, quote = null, keyOf = null) {
  const keys = new Set(offer.pool.map(option => option.key));
  const used = {};
  if (keyOf) applications(quote).filter(item => Number(item.id_promotion) !== offer.id).forEach(item => {
    Object.entries(item.protected_line_quantities || {}).forEach(([key, quantity]) => { used[key] = (used[key] || 0) + Number(quantity || 0); });
  });
  return (lines || []).reduce((sum, line, index) => plain(line) && keys.has(lineKey(line))
    ? sum + Math.max(0, Number(line.qty || 0) - (keyOf ? used[keyOf(line, index)] || 0 : 0)) : sum, 0);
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

export function offerLabel(offer, t, card = false) {
  if (!offer.free) return offer.name.replace(/\s*!+\s*$/, '').trim();
  const quarters = card && offer.pool.every(option => option.type === 'ONE_QUARTER');
  return t(`promotion.gauge.${quarters ? 'quarters' : 'free'}${offer.gift > 1 ? 'Many' : 'One'}`, { need: offer.need, gift: offer.gift });
}
