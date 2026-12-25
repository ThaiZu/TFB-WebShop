// Options of a product (« Salade frisée »). When each piece takes one at most, the sheet
// counts the pieces per option, so that five rolls can have five different ones.

// The only group of the product, when a piece takes one option at most.
export const countedGroup = groups => groups?.length === 1 && Number(groups[0].max_select) === 1 ? groups[0] : null;

const chosen = (group, counts) => group.options.reduce((sum, option) => sum + (counts[option.id] || 0), 0);
const required = group => Number(group.min_select) > 0;

// Pieces without any option: whatever the options do not take. None when a choice is required.
export const plainCount = (group, counts, qty) => required(group) ? 0 : Math.max(0, qty - chosen(group, counts));

// The same sheet as separate lines: one per option, the pieces without option first.
export function countedPieces(group, counts, qty) {
  return [{ qty: plainCount(group, counts, qty), options: [] },
    ...group.options.map(option => ({ qty: counts[option.id] || 0, options: [option] }))].filter(piece => piece.qty > 0);
}

// One piece more or less, for an option or (id null) without. There is always one piece left.
export function changeCount(group, counts, qty, id, delta) {
  const next = id == null ? counts : { ...counts, [id]: Math.max(0, (counts[id] || 0) + delta) };
  return { counts: next, qty: Math.max(1, required(group) ? chosen(group, next) : qty + delta) };
}

// The API says when options go together with menus and offers. Until it does, such a basket is
// refused or loses its offer, so nothing on the page may promise it.
export const optionsCombine = personalization => personalization?.combinable === true;

// What a piece adds to its basket or quote line.
export function pieceSelection(piece, personalization) {
  return piece.options.length ? {
    personalization_selection: { version: personalization.version, option_ids: piece.options.map(option => option.id) },
    ...(optionsCombine(personalization) ? { personalization_combines: true } : {}),
  } : {};
}

export const pieceDelta = piece => piece.options.reduce((sum, option) => sum + Number(option.price_delta || 0), 0);
