import { menusPerChoice } from './webshop-menu-share.js';

// A menu whose steps are all optional would sell the plain product at the menu price:
// its first step with something to choose (the drink) must then be chosen.
export function menuStepRequired(slot, bundle) {
  if (slot.required) return true;
  if (!bundle?.menu_id || bundle.slots.some(item => item.required)) return false;
  return bundle.slots.find(item => item.choices?.length) === slot;
}

const delta = choice => Number(choice.delta) || 0;
const least = slot => Math.max(1, slot.min_select || 1);

// The supplement of a compulsory step is part of the price of the menu line, so the button never
// asks for more than the line said. A step where more choices are allowed, or that several menus
// share, keeps its supplements apart.
function included(slot, bundle) {
  if (!slot.choices?.length || menusPerChoice(slot) > 1 || !menuStepRequired(slot, bundle) || Math.max(1, slot.max_select || 1) > least(slot)) return 0;
  return Math.min(...slot.choices.map(delta));
}

export function menuLinePrice(bundle, unit) {
  const base = bundle.menu_id ? Number(bundle.base_total) : unit + (bundle.price_modifier || 0);
  return (bundle.slots || []).reduce((sum, slot) => sum + included(slot, bundle) * least(slot), base);
}

// Until the compulsory choice is made, the button already counts what it will cost at least.
export function menuStepPending(slot, bundle, picked) {
  return included(slot, bundle) * Math.max(0, least(slot) - picked);
}

// What each choice still adds: one amount when it is the same for all, else one per choice.
export function menuStepExtras(slot, bundle) {
  const part = included(slot, bundle);
  const extras = slot.choices.map(choice => Math.round((delta(choice) - part) * 100) / 100);
  const same = extras.every(extra => extra === extras[0]);
  return { all: same ? extras[0] || 0 : 0, each: extras.map(extra => same ? 0 : extra) };
}
