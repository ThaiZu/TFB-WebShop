// Some menu choices have a custom caption, others already include the portion
// in the translated product name. Never substitute the label for the portion ID.
function withPortion(name, portion) {
  if (!portion || !name || name === portion || name.endsWith(' · ' + portion)) return name;
  return name + ' · ' + portion;
}

export function menuChoiceLabel(choice) {
  return withPortion(choice.label || choice.choice_label || choice.product_name, choice.portion_display_label);
}

// Saved personalization uses the group name and the chosen value as separate fields.
export function orderOptionLabel(option) {
  if (option?.option_id && typeof option.value === 'string') {
    return [option.name, option.value].filter(Boolean).join(' · ');
  }
  return option?.label || option?.name || '';
}

// A language change fetches a fresh quote. Rebuild only the presentation of
// each line, keeping the customer's original selection and the API prices.
export function displayBasketLine(line, product, item, formulaTitle) {
  if (line.bundleOfferId) return line;
  if (line.menu_selection) {
    const menu = item?.menu_snapshot;
    if (!Array.isArray(menu?.components) || !menu.formula_name || !menu.name) return line;
    const base = menu.components.find(component => component.step_id == null);
    const name = base?.product_name || item.product_name;
    if (!name) return line;
    const options = [{label: formulaTitle + ' · ' + menu.formula_name}];
    for (const component of menu.components) {
      if (component.step_id == null) continue;
      const choice = menuChoiceLabel(component);
      if (choice) options.push({label: [component.step_label, choice].filter(Boolean).join(' · ')});
    }
    return {...line, name: menu.name + ' · ' + withPortion(name, base?.portion_display_label), options};
  }
  const option = product?.portionOptions?.find(option => line.id_product_portion != null
    ? Number(option.id_product_portion) === Number(line.id_product_portion)
    : option.v === (line.portion || 'entier'));
  const variant = line.id_product_portion != null || (line.portion && line.portion !== 'entier');
  if (!product || (!option && variant)) {
    if (line.promotion_group || line.personalization_selection || typeof item?.product_name !== 'string'
        || !item.product_name.trim()) return line;
    if (item.id_product != null && Number(item.id_product) !== Number(line.productId)) return line;
    if (item.id_product_portion !== undefined && Number(item.id_product_portion ?? 0) !== Number(line.id_product_portion ?? 0)) return line;
    // A quote can supply a missing variant only if it identifies both the
    // product and the exact portion. Whole products need no portion caption.
    if (variant && (!(Number(item.id_product) > 0) || !(Number(item.id_product_portion) > 0)
        || typeof item.portion_display_label !== 'string' || !item.portion_display_label.trim())) return line;
    return {...line, name: withPortion(item.product_name, item.portion_display_label)};
  }
  const label = option?.label || product.wholeLabel;
  if (line.promotion_group) return {...line, name: product.name, portion_label: label || '1/1'};
  return {...line, name: withPortion(product.name, label)};
}
