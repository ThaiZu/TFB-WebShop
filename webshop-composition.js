// Counts and supplements are per tray. Only ids and quantities go back to the API.
// Only definitive selection rejections allow the order retry key to be released.
const rejections = new Set(['COMPOSITION_REQUIRED', 'COMPOSITION_SELECTION_INVALID', 'COMPOSITION_VERSION_CONFLICT', 'COMPOSITION_UNAVAILABLE']);
export const compositionError = code => rejections.has(code);

export function trayCounts(selection) {
  return Object.fromEntries((selection?.items || []).map(item => [item.item_id, item.quantity]));
}

export function traySummary(definition, counts) {
  if (!definition?.version || !Array.isArray(definition.items) || !definition.items.length) return null;
  const rows = definition.items.map(item => {
    const count = counts[item.id] || 0;
    const limit = item.max_quantity ?? definition.max_pieces;
    return { ...item, count, limit, blocked: !item.is_available || count >= limit };
  });
  const unavailable = rows.reduce((capacity, row) => capacity + (row.is_available ? row.limit : 0), 0) < definition.min_pieces;
  const chosen = rows.filter(row => row.count > 0);
  const total = chosen.reduce((sum, row) => sum + row.count, 0);
  const missing = Math.max(0, definition.min_pieces - total);
  const excess = chosen.some(row => !row.is_available || row.count > row.limit);
  const selection = {
    version: definition.version,
    items: chosen.map(row => ({ item_id: row.id, quantity: row.count })).sort((a, b) => a.item_id - b.item_id)
  };
  return {
    rows, total, missing, selection, unavailable, valid: !unavailable && !missing && !excess && total <= definition.max_pieces,
    full: unavailable || total >= definition.max_pieces, excess,
    leadTime: Math.max(0, ...chosen.map(row => Number(row.lead_time) || 0)),
    delta: chosen.reduce((sum, row) => sum + Math.round(100 * Number(row.price_delta)) * row.count, 0) / 100,
    allergens: chosen.flatMap(row => Array.isArray(row.allergen_codes) ? row.allergen_codes : [null]),
    snapshot: chosen.map(row => ({ item_id: row.id, id_product: row.id_product, name: row.name, quantity: row.count })),
  };
}

export function changeTray(definition, counts, id, delta) {
  const tray = traySummary(definition, counts);
  const item = tray?.rows.find(row => row.id === id);
  if (!item || (delta === 1 ? item.blocked || tray.full : delta !== -1 || !item.count)) return counts;
  return { ...counts, [id]: item.count + delta };
}

export const trayLabel = items => items.map(item => item.quantity + ' × ' + item.name).join(', ');

// Never replace another tray of the same product. Editing targets the basket line, not the SKU.
export function putTray(basket, line, editing) {
  if (editing) return basket.map(item => item.line === line.line ? line : item);
  const same = basket.find(item => item.productId === line.productId && !item.note && !line.note
    && !item.promotion_group && !item.cross_sell_rule_id && !line.cross_sell_rule_id
    && JSON.stringify(item.composition_selection) === JSON.stringify(line.composition_selection));
  if (!same) return [...basket, line];
  return basket.map(item => item === same ? { ...line, line: item.line, qty: Number(item.qty) + Number(line.qty) } : item);
}
