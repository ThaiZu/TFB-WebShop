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

export function saveOrderLines(ref, lines) {
  if (!ref || !lines?.length) return;
  memory.set(ref, lines);
  try { sessionStorage.setItem(KEY + ref, JSON.stringify(lines)); } catch { /* memory copy is enough */ }
}

export function readOrderLines(ref) {
  try {
    const lines = JSON.parse(sessionStorage.getItem(KEY + ref));
    if (Array.isArray(lines)) return lines;
  } catch { /* fall back to memory */ }
  return memory.get(ref) || [];
}
