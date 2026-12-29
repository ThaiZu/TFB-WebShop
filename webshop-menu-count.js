// Several menus at once: each step counts its choices (4 Cola, 3 Zero, 3 Fanta), because the API
// takes one drink per basket line. One menu keeps its tiles.
import { menuStepRequired } from './webshop-menu-price.js';
import { menusPerChoice } from './webshop-menu-share.js';

// `counts` is { stepId: { choiceId: number } }. It may hold more than the number of menus after some
// were taken away: only what fits is shown and sold, the rest comes back with the menus.
const sum = values => Object.values(values || {}).reduce((total, n) => total + n, 0);

// How many choices a step takes for so many menus: one each, or one bread for two people, rounded up.
export const stepNeed = (slot, qty) => Math.ceil(qty / menusPerChoice(slot));

// Counting works when every step takes one choice per menu.
export const menuCountable = bundle => !!bundle?.menu_id && bundle.slots?.length > 0
  && bundle.slots.every(slot => Math.max(1, slot.max_select || 1) === 1);

// The step that carries the number of menus: the first compulsory one, usually the drink.
// A shared step never does: one bread more is not one person more.
export const menuLead = bundle => bundle.slots.find(slot => menuStepRequired(slot, bundle) && menusPerChoice(slot) === 1) || null;

export function stepCounts(slot, counts, qty) {
  const fitting = {};
  let left = stepNeed(slot, qty);
  for (const { id } of slot.choices) {
    const n = Math.min(left, counts[slot.id]?.[id] || 0);
    if (n > 0) { fitting[id] = n; left -= n; }
  }
  return fitting;
}
export const stepTotal = (slot, counts, qty) => sum(stepCounts(slot, counts, qty));

// More menus: a step where all of them had the same choice keeps it for the new ones.
export function resizeMenus(bundle, counts, from, to) {
  if (to <= from) return counts;
  return Object.fromEntries(bundle.slots.map(slot => {
    const own = counts[slot.id] || {}, used = Object.keys(own).filter(id => own[id] > 0);
    return [slot.id, used.length === 1 && own[used[0]] >= stepNeed(slot, from) ? { [used[0]]: stepNeed(slot, to) } : own];
  }));
}

// One more or less of a choice. A free menu is filled first; once all are, the lead step adds or removes one.
export function changeMenuCount(bundle, counts, qty, slot, id, delta) {
  const own = stepCounts(slot, counts, qty), total = sum(own), lead = menuLead(bundle)?.id === slot.id;
  if (delta > 0 && total >= stepNeed(slot, qty) && !lead || delta < 0 && !own[id]) return { counts, qty };
  const next = Math.max(1, total >= qty && lead ? qty + delta : qty);
  return { qty: next, counts: { ...resizeMenus(bundle, counts, qty, next), [slot.id]: { ...own, [id]: (own[id] || 0) + delta } } };
}

// Two splits of the same menus, crossed into the fewest lines.
export function crossPieces(first, second) {
  const out = [];
  let i = 0, j = 0, a = first[0]?.qty, b = second[0]?.qty;
  while (i < first.length && j < second.length) {
    const qty = Math.min(a, b);
    out.push({ ...first[i], ...second[j], qty, picks: [...(first[i].picks || []), ...(second[j].picks || [])] });
    a -= qty; b -= qty;
    if (!a) a = first[++i]?.qty;
    if (!b) b = second[++j]?.qty;
  }
  return out;
}

// The basket lines: { qty, picks: [{ slot, choice }] }, one per combination.
export function menuPieces(bundle, counts, qty) {
  return bundle.slots.reduce((pieces, slot) => {
    const own = stepCounts(slot, counts, qty), free = qty - sum(own);
    return crossPieces(pieces, [
      ...slot.choices.filter(choice => own[choice.id]).map(choice => ({ qty: own[choice.id], picks: [{ slot, choice }] })),
      ...(free > 0 ? [{ qty: free, picks: [] }] : []),
    ]);
  }, [{ qty, picks: [] }]);
}

// What the picked choices of a menu add to a basket line.
export const menuPieceLine = (bundle, picks, product) => ({
  menu_selection: { menu_id: bundle.menu_id, version: bundle.version, formula_id: bundle.id,
    steps: bundle.slots.map(slot => ({ step_id: slot.id, choice_ids: picks.filter(pick => pick.slot.id === slot.id).map(pick => pick.choice.id) })) },
  lead_time: Math.max(product.lead_time || 0, ...picks.map(pick => pick.choice.lead_time || 0)),
  menu_product_ids: [product.id, ...picks.map(pick => pick.choice.product_id)],
  // A « multi » step is always sent as a list, even when a single choice is allowed.
  bundleSlots: Object.fromEntries(picks.map(({ slot, choice }) => [slot.id, slot.kind === 'multi' ? [choice.id] : choice.id])),
});
