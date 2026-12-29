// One bread for two people on the cheese platters, rounded up: 3 people get 2 breads.
// TF Buddy has no field for it yet: the products are listed here, and the API has the last word
// as soon as a step says `menus_per_choice` itself.
// The menu needs one optional step with all the breads. While it has two compulsory ones, the API
// wants a bread of each for every platter, so nothing is shared.
export const SHARED_BREAD_PRODUCT_IDS = new Set([
  2200001, // Plateau de fromage
  2200003, // Plateau Raclette - Classique
  2200004, // Plateau de fromage & salaisons
]);
const MENUS_PER_BREAD = 2;

export const menusPerChoice = slot => Math.max(1, Math.floor(Number(slot?.menus_per_choice)) || 1);

export function shareMenuSteps(productId, bundles) {
  if (!SHARED_BREAD_PRODUCT_IDS.has(Number(productId)) || !Array.isArray(bundles)) return bundles;
  return bundles.map(bundle => {
    const [slot, ...others] = bundle.slots || [];
    if (!bundle.menu_id || !slot || others.length || slot.required || Math.max(1, slot.max_select || 1) > 1 || slot.menus_per_choice != null) return bundle;
    return { ...bundle, slots: [{ ...slot, menus_per_choice: MENUS_PER_BREAD }] };
  });
}
