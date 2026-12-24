import { useEffect, useRef } from 'react';

// Desktop basket: a product just added goes under the last line, often out of sight. The basket scrolls to it.
// Approved on 24/12/2026 (docs/maquettes/panier-defilement), speed « Rapide ».
const SPEED = 300; // px per second

// The product just added, or null. A first product or a restored basket is already at the top.
export function newRow(before, after) {
  return before?.length ? after.filter((key) => !before.includes(key)).pop() ?? null : null;
}

// How far to scroll so that the line is in view; one taller than the view stops at its top.
export function glideDistance(line, view) {
  const top = line.top - view.top, bottom = line.bottom - view.bottom;
  if (bottom > 0 && top > 0) return Math.min(top, bottom);
  if (bottom < 0 && top < 0) return Math.max(top, bottom);
  return 0;
}

// One image of the movement: soft when leaving, soft when arriving.
export function glideStep(left, v, seconds) {
  const speed = v + (Math.min(SPEED, Math.abs(left) * 3 + 10) - v) * Math.min(1, seconds * 5);
  return { v: speed, move: Math.sign(left) * Math.min(Math.abs(left), speed * seconds) };
}

function createGlide(box) {
  let line = null, position = 0, v = 0, last = 0, frame = 0;
  // Read at each image: the prices arrive during the movement and change the heights.
  const target = () => {
    const view = box.getBoundingClientRect(), dock = box.querySelector('.ws-basket__dock')?.getBoundingClientRect();
    const distance = glideDistance(line.getBoundingClientRect(), { top: view.top, bottom: dock ? dock.top : view.bottom });
    return Math.max(0, Math.min(box.scrollHeight - box.clientHeight, box.scrollTop + distance));
  };
  const pause = () => { cancelAnimationFrame(frame); frame = 0; v = 0; };
  const release = () => { pause(); line = null; };
  const step = (now) => {
    if (!line?.isConnected) return release();
    const seconds = Math.min(0.05, Math.max(0, now - last) / 1000), end = target();
    last = now;
    const next = glideStep(end - position, v, seconds);
    v = next.v; position += next.move;
    if (Math.abs(end - position) < 0.5) { box.scrollTop = end; return pause(); }
    box.scrollTop = position;
    frame = requestAnimationFrame(step);
  };
  // A second product during the movement only moves the end further: no jump, no new start.
  const show = (next = line) => {
    line = next;
    if (!line?.isConnected || frame) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { box.scrollTop = target(); return; }
    position = box.scrollTop; last = performance.now();
    frame = requestAnimationFrame(step);
  };
  // The hand of the customer wins, until the next product.
  const hands = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
  hands.forEach((name) => box.addEventListener(name, release, { passive: true }));
  return { show, destroy() { release(); hands.forEach((name) => box.removeEventListener(name, release)); } };
}

// `box`: the element that scrolls. `rows`: the keys of its lines, in order (data-row on each line).
// `priced`: changes when the prices arrive; the line stays in view if the total takes more room.
export function useBasketGlide(box, rows, priced, enabled) {
  const glide = useRef(null), known = useRef(null);
  useEffect(() => {
    if (!enabled || !box.current) return undefined;
    glide.current = createGlide(box.current);
    return () => { glide.current.destroy(); glide.current = null; };
  }, [enabled]);
  useEffect(() => {
    const added = newRow(known.current, rows);
    known.current = rows;
    const line = added && [...(box.current?.querySelectorAll('[data-row]') || [])].find((item) => item.dataset.row === added);
    glide.current?.show(line || undefined);
  }, [rows.join('|'), priced]);
}
