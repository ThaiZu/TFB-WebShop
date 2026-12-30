// What « + » does on a product card: add straight to the basket, or open the sheet when there is something to choose.
import { optionKey } from './webshop-promotion-gauge.js';
import { pregnancyOptionApplies } from './webshop-pregnancy-option.js';

// `promoted`: ids of the products named by a running offer. Menus, personalization and the
// pregnancy choice exist only in the standard shop, not in an office menu.
export function needsChoice(product, { standard = true, promoted = new Set() } = {}) {
  return !!(product.portions || product.options?.length || product.upsells?.length || product.bundle
    || (standard && (product.has_composition || product.has_menu_options || product.has_personalization || pregnancyOptionApplies(product) || promoted.has(Number(product.id)))));
}

// Every product an offer names, bought or given, whatever the kind of offer.
export function promotedProducts(suggestions) {
  return (Array.isArray(suggestions) ? suggestions : []).filter(item => item.is_available !== false)
    .flatMap(item => [...(item.items || []), ...(item.reward_options || [])].map(entry => Number(entry.id_product)));
}

// A customer who marked allergens sees the sheet first when the product contains one, or when its list is missing or unclear.
export function allergyCheck(product, highlighted, resolve) {
  if (!highlighted.length) return false;
  if (!Array.isArray(product.allergens)) return true;
  return product.allergens.map(resolve).some(id => !id || highlighted.includes(id));
}

// The basket line one more tap can raise: the same product, without anything chosen or offered on it.
export function plainLine(basket, key) {
  return basket.find(line => optionKey(line.productId, line.id_product_portion) === key && !line.promotion_group && !line.menu_selection
    && !line.bundleId && !line.bundleOfferId && !line.composition_selection && !line.personalization_selection && !line.cross_sell_rule_id && !(line.options || []).length);
}
