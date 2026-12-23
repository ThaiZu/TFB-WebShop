import { localCatalogueImage } from './webshop-local-images.js';

const plain = value => String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

// Order of the home page and of the category strip, agreed with the owner on 23/12/2026.
// The API sends no display order. Names are matched on the French base name, so the order
// is the same in every language. An unknown category goes last.
const ORDER = [/viennois/, /boulang|pain/, /patisser/, /tarte/, /quiche/, /traiteur/, /fete/, /biscuit/, /epicerie/, /boisson/];
export function categoryRank(name) {
  const index = ORDER.findIndex(pattern => pattern.test(plain(name)));
  return index < 0 ? ORDER.length : index;
}

// Drawing used when a product or a subcategory has no picture of its own.
const DRAWINGS = [
  [/quiche/, 'quiches'], [/tarte|tartiss|tartocake|crout/, 'tartes'], [/viennois/, 'viennoiserie'],
  [/pain|boulang|cougnou|galette/, 'boulangerie'], [/cookie|biscuit|financier|choco/, 'biscuiterie'],
  [/sandwi|salad|wrap|soupe|plat|fromage|snack|traiteur/, 'traiteur'],
  [/patisser|cake|entremet|dessert|buche/, 'patisserie'],
];
export function drawingKey(name) {
  return DRAWINGS.find(([pattern]) => pattern.test(plain(name)))?.[1] || null;
}
export function categoryDrawing(category, groups = []) {
  const picture = key => key && localCatalogueImage('category_icons', [key]);
  return picture(drawingKey(category?.base_name || category?.name))
    || groups.map(group => group.webshop_image?.url || picture(drawingKey(group.base_name || group.name))).find(Boolean)
    || null;
}

// Occurrence of a period on the chosen day. A recurring period repeats every year between
// from_md and to_md (month and day as a number: 1018 is 18 October) and may cross 1 January.
// Returns null when the period is over or has not started, {} when it has no usable dates.
export function periodWindow(period, day) {
  if (!day) return {};
  const from = Number(period.from_md), to = Number(period.to_md);
  if (Number(period.is_recurring) === 1 && from > 0 && to > 0) {
    const year = Number(day.slice(0, 4)), md = Number(day.slice(5, 7) + day.slice(8, 10));
    const crosses = from > to;
    if (crosses ? md < from && md > to : md < from || md > to) return null;
    const startYear = crosses && md <= to ? year - 1 : year;
    const iso = (y, value) => `${y}-${String(Math.floor(value / 100)).padStart(2, '0')}-${String(value % 100).padStart(2, '0')}`;
    return { start: iso(startYear, from), end: iso(crosses ? startYear + 1 : startYear, to) };
  }
  const start = String(period.start_date || '').slice(0, 10), end = String(period.end_date || '').slice(0, 10);
  if ((start && day < start) || (end && day > end)) return null;
  return { ...(start ? { start } : {}), ...(end ? { end } : {}) };
}
