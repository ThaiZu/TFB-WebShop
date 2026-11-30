export const isMenuUnavailable = code => typeof code === 'string' && code.toLowerCase() === 'product_menu_unavailable';

export function menuAvailabilityKey(shop, product, date, language, mode) {
  const day = date instanceof Date
    ? [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
    : date;
  return JSON.stringify([shop, product, day, language, mode]);
}
