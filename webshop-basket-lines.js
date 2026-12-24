// What a basket line shows: its portion apart from the name, and the units an offer gives away.
export function splitPortion(line) {
  const name = String(line?.name || ''), cut = name.lastIndexOf(', ');
  return line?.portion && line.portion !== 'entier' && cut > 0 ? { name: name.slice(0, cut), portion: name.slice(cut + 2) } : { name, portion: '' };
}

// Whole units the quote gives away on this line. The amount is checked too: a price is never announced as free by mistake.
export function freeUnits(item) {
  const quantity = Number(item?.quantity), free = Number(item?.free_quantity), off = Number(item?.item_discount_value);
  const unit = (Number(item?.total_gross_value_after_discount) + off) / quantity;
  return Number.isInteger(free) && free > 0 && free <= quantity && off >= free * unit - 0.01 ? free : 0;
}

// True when the lines alone account for the promotion: it is then not repeated above the total.
export function reductionsOnLines(totals, rows) {
  return totals.remise > 0 && Math.abs(rows.reduce((sum, row) => sum + row.promotionDiscount, 0) - totals.remise) < 0.005;
}

export function shortAddress(address) {
  return String(address || '').replace(/, \d{4} /, ', ');
}
