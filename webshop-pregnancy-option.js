// Case « Pour une femme enceinte » sur les plateaux fromage.
// Le client la coche dans la fiche produit : la boutique prépare alors une
// version adaptée (fromages au lait pasteurisé, sans charcuterie crue).
// TF Buddy n'a pas de champ pour ça : la liste des produits est tenue ici et
// le choix part dans la note de la commande, que la boutique reçoit.
// Pour ajouter un plateau, ajouter son id TF Buddy à la liste.
export const PREGNANCY_PRODUCT_IDS = new Set([
  2200001, // Plateau de fromage
  2200003, // Plateau Raclette - Classique
  2200004, // Plateau de fromage & salaisons
]);

export function pregnancyOptionApplies(product) {
  return !!product && PREGNANCY_PRODUCT_IDS.has(Number(product.id ?? product.productId));
}

// Ligne ajoutée à la note de commande, toujours en français : c'est la
// boutique qui la lit, pas le client.
export function pregnancyOrderNote(basket) {
  const lines = (Array.isArray(basket) ? basket : []).filter((line) => line && line.pregnancy_safe);
  if (!lines.length) return null;
  return 'Version femme enceinte : ' + lines.map((line) => `${line.name} × ${line.qty}`).join(', ');
}

// Place laissée au commentaire du client : la ligne ajoutée compte dans la limite de l'API.
export function orderNoteRoom(limit, basket) {
  const line = pregnancyOrderNote(basket);
  return line ? Math.max(0, limit - line.length - 1) : limit;
}

export function orderNoteWithPregnancy(note, basket) {
  const text = [typeof note === 'string' ? note.trim() : '', pregnancyOrderNote(basket)].filter(Boolean).join('\n');
  return text || null;
}
