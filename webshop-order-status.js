// API completion means preparation finished; only pickup closes the purchase.
export function orderStatusName(status) {
  const key = String(status || 'new').toLowerCase();
  return ({new:'new',in_production:'inProduction',completed:'ready',ready:'ready',picked_up:'completed',unpicked:'notCollected',cancelled:'cancelled',canceled:'cancelled'})[key] || 'unknown';
}

export function paymentStatusName(status) {
  const key = String(status || 'pending').toLowerCase();
  return ['paid','pending','failed','refunded'].includes(key) ? key : 'unknown';
}

// « Sam. 26 déc. · 10:00 » for a pickup or delivery, the day alone for a purchase in the shop,
// the order number when no date is known.
export function orderWhen(order, locale, today = new Date()) {
  const slot = String(order.slot?.dateTime || ''), raw = slot || (order.source === 'store' ? String(order.createdAt || '') : '');
  const timed = /\d:\d{2}/.test(raw), at = new Date(timed ? raw.replace(' ', 'T') : `${raw}T12:00`);
  if (!raw || Number.isNaN(at.getTime())) return order.orderRef;
  const other = at.getFullYear() !== today.getFullYear();
  const day = at.toLocaleDateString(locale, { day: 'numeric', month: 'short', ...(other ? { year: 'numeric' } : { weekday: 'short' }) });
  const text = day.charAt(0).toUpperCase() + day.slice(1);
  return slot && timed ? `${text} · ${at.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}` : text;
}
