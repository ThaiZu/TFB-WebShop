// Product sheet: after each choice, the next one comes into view and takes the focus.

// Steps say where they stand with data-state: « needed » (must be completed), « open » (may be), « done » (full).
export const stepState = (count, { max = 1, required = false, min = 1 }) =>
  count >= Math.max(1, max || 1) ? 'done' : required && count < Math.max(1, min || 1) ? 'needed' : 'open';

// The step to show after a choice in step `index`: null to stay there, -1 when nothing is left.
export function stepAfter(states, index) {
  if (states[index] !== 'done') return null;
  const next = states.findIndex((state, i) => i > index && state !== 'done');
  return next >= 0 ? next : states.indexOf('needed');
}

// Brings `target` under the top of `box`, clear of what floats above it. A target already in full view stays where it is.
export function showStep(box, target, floating = null) {
  if (!box || !target?.isConnected) return;
  if (!target.matches('button')) target.tabIndex = -1;
  target.focus({ preventScroll: true });
  if (!box.contains(target)) return;
  const area = box.getBoundingClientRect(), place = target.getBoundingClientRect(), over = floating?.getBoundingClientRect();
  const top = Math.max(area.top, over && over.bottom > area.top && over.top < area.bottom ? over.bottom : 0) + 8;
  if (place.top >= top - 8 && place.bottom <= area.bottom) return;
  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  box.scrollTo({ top: Math.max(0, box.scrollTop + place.top - top), behavior: still ? 'auto' : 'smooth' });
}
