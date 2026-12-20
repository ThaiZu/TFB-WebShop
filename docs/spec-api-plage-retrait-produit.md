# Plage de retrait par produit

Spec pour l'API centrale (`/api/v1`) et l'ERP. Rédigée le 20/12/2026.

## Le besoin

On veut pouvoir dire, pour un produit donné, que la date de retrait ou de
livraison doit tomber dans une plage. Exemple : la galette se commande dès
maintenant, mais ne se retire qu'entre le 2 et le 15 janvier.

Le produit reste visible et commandable. Seuls les jours de retrait sont
limités. La plage est optionnelle : un produit sans plage se comporte comme
aujourd'hui.

Ce n'est pas la même chose qu'une gamme (`availability_periods`). Une gamme
décide si le produit apparaît au catalogue pour une date donnée. La plage de
retrait décide quels jours le client peut choisir quand le produit est dans
son panier. Les deux peuvent exister sur le même produit.

## Ce qui se passe aujourd'hui

Tests faits le 20/12/2026 sur l'API en ligne, boutique 4 (Halle).

La Galette Frangipane (id 4100013) est dans la gamme « Épiphanie », du 01/11
au 15/01, chaque année.

- `GET /shops/4/products/available?date=2027-01-20` : la galette n'est plus
  dans la liste. La gamme la masque, ce qui est normal.
- `GET /availability/days?shopId=4&mode=collect&from=2027-01-12&to=2027-01-19&productIds=4100013` :
  les 16, 17, 18 et 19/01 sortent `available: true`. La réponse est la même
  avec ou sans `productIds`. Rien ne limite donc les jours de retrait d'un
  produit.

## 1. Données

Un réglage par produit, au niveau de la marque (comme les gammes). Pas de
réglage par boutique pour l'instant.

| Champ | Type | Sens |
|---|---|---|
| `is_recurring` | bool | `true` : la plage revient chaque année |
| `start_date`, `end_date` | date | plage fixe, si `is_recurring = false` |
| `from_md`, `to_md` | int MMJJ | plage annuelle, si `is_recurring = true` (ex. `102` et `115`) |
| `is_active` | bool | permet de couper la règle sans l'effacer |

Bornes incluses. Une plage annuelle peut passer le nouvel an (`from_md` plus
grand que `to_md`, par exemple 1226 → 115), comme les gammes aujourd'hui.

Dans l'ERP, sur la fiche produit : un bloc « Plage de retrait (optionnelle) »
avec « du », « au » et une case « chaque année ».

## 2. Catalogue

Routes concernées : `GET /shops/{id}/products/available` et le catalogue
bureau `GET /webshop/offices/{officeId}/catalog`.

Chaque produit renvoie un champ `pickup_window`, `null` s'il n'a pas de plage.

```json
"pickup_window": {
  "from": "2027-01-02",
  "to": "2027-01-15",
  "is_recurring": true
}
```

`from` et `to` sont des dates réelles, calculées par le serveur : la plage en
cours, ou la prochaine si elle est passée. Le webshop n'a pas à calculer la
récurrence.

La plage ne filtre jamais le catalogue. Un produit dont la plage est passée ou
à venir reste dans la liste (la gamme, elle, continue de filtrer comme
aujourd'hui).

## 3. Jours disponibles

Route : `GET /availability/days`. Le webshop envoie déjà
`productIds=1,2,3`, avec les produits du panier et ceux contenus dans les
menus.

Un jour devient indisponible s'il est hors de la plage d'au moins un de ces
produits :

```json
{
  "iso": "2026-12-30",
  "available": false,
  "reason": "product_window",
  "product_ids": [4100013]
}
```

`product_ids` donne les produits qui bloquent ce jour. Le webshop s'en sert
pour écrire « Galette Frangipane : retrait du 2 au 15 janv. ».

Avec plusieurs produits limités, seuls les jours communs restent ouverts. Si
les plages ne se croisent pas, tous les jours sortent indisponibles et le
webshop l'explique au client.

Quand un jour a plusieurs raisons, on garde la plus parlante dans cet ordre :
`closed`, `holiday`, `product_window`, `lead_time`, `cutoff`. Une boutique
fermée reste la vraie raison, même pour un produit limité.

La règle vaut pour les deux modes (`collect` et `delivery`), y compris la
livraison bureau avec `officeId` ou `siteId`.

Sans `productIds`, la réponse ne change pas.

## 4. Créneaux

Route : `GET /availability/slots`. Si `productIds` est envoyé et que la date
est hors plage, tous les créneaux sortent `available: false` avec
`reason: "product_window"`. Sinon rien ne change.

## 5. Commande

Route : `POST /webshop/orders`. Le serveur refuse la commande si
`deliveryDate` est hors de la plage d'un produit du panier, menus compris. Le
masquage côté webshop ne suffit pas : un panier gardé d'une visite à l'autre
ou un appel direct doivent être bloqués ici.

Réponse attendue, HTTP 409 :

```json
{
  "code": "WEBSHOP_PRODUCT_PICKUP_WINDOW",
  "error": "« Galette Frangipane » se retire du 02/01 au 15/01.",
  "product": "Galette Frangipane",
  "id_product": 4100013,
  "pickup_window": { "from": "2027-01-02", "to": "2027-01-15", "is_recurring": true }
}
```

Le devis (`POST /webshop/cart/quote`) ne refuse pas : la date peut encore
changer pendant que le client remplit son panier. C'est la commande qui
tranche.

La date comparée est la date de retrait dans le fuseau de la boutique
(Europe/Brussels), pas la date du jour de commande.

## 6. Cas de test

Galette avec une plage annuelle du 2 au 15 janvier. Aujourd'hui : 20/12/2026.

| Appel | Attendu |
|---|---|
| Catalogue, `date=2026-12-22` | galette présente, `pickup_window` du 2027-01-02 au 2027-01-15 |
| Jours du 28/12 au 05/01, `productIds=4100013` | 28/12 au 01/01 en `product_window` ; à partir du 02/01, ouverts (sauf fermeture boutique) |
| Mêmes jours sans `productIds` | comme aujourd'hui |
| Galette + produit limité du 10/01 au 31/01 | seuls les 10 au 15/01 sont ouverts |
| Galette + produit limité du 20/01 au 31/01 | aucun jour ouvert |
| Commande galette pour le 20/01/2027 | 409 `WEBSHOP_PRODUCT_PICKUP_WINDOW` |
| Commande galette pour le 05/01/2027 | acceptée |
| Plage annuelle 26/12 → 15/01, catalogue lu le 20/01/2027 | `pickup_window` du 2027-12-26 au 2028-01-15 |
| Produit sans plage | aucun changement nulle part |

## 7. Côté webshop

Ce qu'on fera dans ce dépôt quand l'API sera prête :

- afficher la plage sur la carte et la fiche produit (« Retrait du 2 au 15 janv. ») ;
- griser les jours `product_window` dans le calendrier, avec le nom du produit ;
- quand on ajoute un produit alors que la date choisie est hors plage, proposer la première date possible ;
- traduire le code `WEBSHOP_PRODUCT_PICKUP_WINDOW` dans les 4 langues.

## Questions ouvertes

- Faut-il un jour une plage différente par boutique ?
- Si la galette reste dans la gamme « Épiphanie » (01/11 au 15/01), elle est
  visible jusqu'au 15/01 et se retire du 2 au 15/01. Si on veut qu'elle soit
  visible toute l'année, il faut la sortir de la gamme. À confirmer avec la
  marque.
