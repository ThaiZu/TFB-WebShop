// Items of an order placed without an account. The API does not return them to a guest,
// so the confirmation shows what this browser has just ordered, with the prices of the
// last quote. Kept for this tab only, without comments, and cleared at logout.
const KEY = 'ws.order.lines.';
const memory = new Map();
globalThis.window?.addEventListener?.('ws:payment-logout', () => memory.clear());

export function orderLines(rows) {
  return rows.map(row => {
    const quantity = row.isPromotion ? 1 : row.quantity;
    return {
      name: row.isPromotion && row.promotion ? row.promotion.display_name : row.line.name,
      quantity, unitGrossPrice: quantity ? row.price / quantity : row.price, totalGross: row.price,
      options: (row.isPromotion ? row.lines.map(line => `${line.qty} × ${line.name}`)
        : (row.line.options || []).map(option => option.label)).filter(Boolean).map(label => ({ label })),
    };
  });
}

export function saveOrderLines(ref, lines, total) {
  if (!ref || !lines?.length) return;
  // Use the accepted quote, since discounts may make the sum of display rows different.
  const snapshot = { lines, totalMinor: Number.isFinite(total) ? Math.round(total * 100) : null };
  memory.set(ref, snapshot);
  try { sessionStorage.setItem(KEY + ref, JSON.stringify(snapshot)); } catch { /* memory copy is enough */ }
}

function readSnapshot(ref) {
  if (memory.has(ref)) return memory.get(ref);
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY + ref));
    if (Array.isArray(saved)) return {lines: saved}; // Existing tabs before quote totals.
    if (Array.isArray(saved?.lines)) return saved;
  } catch { /* storage unavailable */ }
  return null;
}

export function readOrderLines(ref) {
  return readSnapshot(ref)?.lines || [];
}

export function acceptedTotalMinor(ref) {
  const value = readSnapshot(ref)?.totalMinor;
  return Number.isSafeInteger(value) ? value : null;
}
