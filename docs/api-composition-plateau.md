# Plateau à composer : structure de l'API et fiche produit

Exemple suivi : « Plateau mini sandwiches - 20 pièces » (produit 5610002). Le client choisit les sandwichs du plateau, jusqu'à 20 pièces.
Maquette : `docs/maquettes/options-produit/maquette.html`, branche `claude/practical-thompson-joy7nx` du dépôt TFB-WebShop.

État au 25/12/2026 : rien n'existe dans l'API, rien n'est codé dans le webshop. Tout ce qui porte le nom `composition` ci-dessous est une proposition, calquée sur `personalization`.

## Pourquoi pas les menus ni les options actuels

- Un choix de menu ne peut être pris qu'une fois. Deux fois le même `choice_id` renvoie `MENU_SELECTION_INVALID`. Or il faut pouvoir dire « 6 Thon ».
- Une option de `personalization` n'a pas de quantité non plus.

## 1. Catalogue

`GET /api/v1/shops/{shop}/products/available` : ajouter `has_composition` (booléen), comme `has_personalization`.

## 2. Lire la composition

`GET /api/v1/webshop/shops/{shop}/products/{id}/composition?lang_code=fr&date=2026-12-28&mode=collect`

```json
{
  "version": 1,
  "name": "Composition",
  "min_pieces": 20,
  "max_pieces": 20,
  "items": [
    {
      "id": 1,
      "id_product": 2300010,
      "name": "Thon",
      "image_url": "https://…/thon.webp",
      "allergen_codes": ["cereals_gluten", "eggs", "mustard"],
      "price_delta": "0.00",
      "max_quantity": null,
      "is_available": true
    }
  ]
}
```

| Champ | Rôle |
|---|---|
| `version` | Change à chaque modification dans le Panel |
| `name` | Titre affiché, traduit selon `lang_code` |
| `min_pieces` | Nombre de pièces à atteindre pour commander |
| `max_pieces` | Nombre de pièces à ne pas dépasser |
| `items[].id` | Identifiant de la ligne, renvoyé dans le panier |
| `items[].id_product` | Produit réel, pour le stock et la préparation |
| `items[].price_delta` | Supplément par pièce, `"0.00"` si compris |
| `items[].max_quantity` | Limite pour ce sandwich, `null` sans limite |
| `items[].is_available` | `false` si épuisé ou non vendu ce jour-là |

Sans composition : `{"version": 0, "items": []}`, comme `personalization` aujourd'hui.

## 3. Panier et commande

Même champ dans `POST /api/v1/webshop/cart/quote` et dans la création de commande :

```json
{
  "line_key": "web-1",
  "id_product": 5610002,
  "quantity": 1,
  "composition_selection": {
    "version": 1,
    "items": [
      { "item_id": 1, "quantity": 12 },
      { "item_id": 2, "quantity": 8 }
    ]
  }
}
```

Les quantités valent pour un plateau. Avec `quantity: 2`, la boutique prépare deux plateaux identiques. Deux plateaux différents font deux lignes.

Réponse, en plus des champs actuels de la ligne :

```json
{
  "composition_selection": { "version": 1, "items": [{ "item_id": 1, "quantity": 12 }, { "item_id": 2, "quantity": 8 }] },
  "composition_snapshot": [
    { "item_id": 1, "id_product": 2300010, "name": "Thon", "quantity": 12, "unit_gross": "0.00" },
    { "item_id": 2, "id_product": 2300016, "name": "Club", "quantity": 8, "unit_gross": "0.00" }
  ]
}
```

Règles côté serveur :

- Prix d'une ligne = `quantity` × (prix du plateau + somme des `price_delta` × quantité).
- Le total des pièces doit être entre `min_pieces` et `max_pieces`.
- `composition_snapshot` est gardé avec la commande et sort sur le bon de préparation, le ticket et le mail.
- Le stock baisse pour chaque sandwich choisi.
- Les promotions et bons sur le plateau continuent de s'appliquer.

| Code (HTTP 422) | Quand |
|---|---|
| `COMPOSITION_REQUIRED` | Plateau à composer envoyé sans composition |
| `COMPOSITION_SELECTION_INVALID` | Mauvais total, quantité nulle ou négative, `item_id` inconnu ou répété |
| `COMPOSITION_VERSION_CONFLICT` | `version` dépassée |
| `COMPOSITION_UNAVAILABLE` | Un des sandwichs n'est plus disponible |

## 4. Fiche produit dans le Panel

Un bloc « Composition » sur la fiche du plateau :

- activer ou non la composition
- titre en FR, NL et PL
- nombre de pièces minimum et maximum (20 et 20)
- liste de produits, dans l'ordre voulu, avec supplément et limite éventuels

## 5. Fiche produit dans le webshop

| | Avant | Après |
|---|---|---|
| Composition | absente | juste sous les allergènes, avant les formules et les promotions |
| Choix | aucun | photo, nom et − / + pour chaque sandwich |
| Avancement | aucun | « 16/20 » et une barre de 20 segments |
| Maximum atteint | sans objet | tous les + sont bloqués |
| Bouton | « Ajouter au panier » | « Encore 4 pièces » tant que `min_pieces` n'est pas atteint |
| Allergènes | ceux du plateau | ceux des sandwichs choisis |
| Prix | 50,00 € | 50,00 € plus les suppléments, sans rien afficher à 0 € |
| « + » sur la carte | ajoute directement | ouvre la fiche |
| Panier | nom du plateau | nom du plateau et « 12 × Thon, 8 × Club » |

Fichiers concernés le jour où l'API est prête : `webshop-catalog-adapter.js` (drapeau), `webshop-catalog-api.jsx` (lecture), `webshop-full-bundle.jsx` (fiche, panier, commande), `webshop-quote-api.jsx` (envoi), `webshop-quick-add.js` (carte), `webshop-i18n.jsx` et `public/locales` (messages).

## 6. À décider

- Les sandwichs garnis de l'API (Thon 2300010, Club 2300016…) sont des demi-baguettes entières, vendues de 5,80 € à 6,50 € pièce à Sombreffe. Pour un plateau, il faut des produits « mini », sinon le stock et les recettes seront faux. Il n'existe aujourd'hui qu'un seul « Mini sandwiche garni / pièces » (5610003).
- 20 pièces exactement, ou un plateau moins rempli est-il permis ? La maquette demande les 20.

## 7. Options combinées, déjà attendu par le webshop

Le webshop de test sait déjà gérer une option différente par pièce. Il reste deux points dans l'API :

- accepter `personalization_selection` avec `menu_selection` (aujourd'hui `PERSONALIZATION_CONTEXT_UNSUPPORTED`)
- compter les lignes avec option dans les promotions : 5 Cinnamon rolls (1300018) dont certains avec option doivent coûter 12,00 € à Sombreffe, pas 15,00 €

Quand les deux marchent, ajouter `"combinable": true` à la réponse de `personalization`. Le webshop s'adapte alors tout seul.
