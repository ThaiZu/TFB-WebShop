// Texte de présentation d'un produit dans la fiche du webshop.
// TF Buddy le porte dans deux champs sans traduction : information_1 est le
// texte français, information_2 le texte néerlandais (décision du 04/12/2026).
// En néerlandais on ne montre que information_2 : jamais le français à sa place.
// Les autres langues, qui n'ont pas de texte à elles, reçoivent le français,
// comme le nom du produit.
const text = (value) => (typeof value === 'string' && value.trim() ? value.trim() : null);

export function productInformation(product, lang) {
  if (!product) return null;
  const language = String(lang || 'fr').toLowerCase().split(/[-_]/)[0];
  return language === 'nl' ? text(product.information_2) : text(product.information_1);
}
