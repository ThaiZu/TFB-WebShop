# Bureau : personne responsable et confirmation par SMS

Maquette : `docs/maquettes/bureau-responsable/planche.html` (images dans le même dossier).

---

## 1. Ce qu'on veut

Un bureau travaille pour une société. Quelqu'un dans ce bureau commande au nom de
la société : c'est le **responsable**. Aujourd'hui le webshop ne sait pas qui c'est,
et n'importe quel membre rattaché au bureau peut faire passer une commande sur la
facture de l'entreprise.

Trois choses à ajouter :

1. Un bureau est lié à une personne responsable, qui commande pour la personne morale.
2. Si la société paie en différé (facture groupée), le responsable **doit** avoir un
   numéro de mobile confirmé. Sans numéro, pas de commande sur facture.
3. Chaque commande sur facture est confirmée par un code reçu par SMS sur ce numéro.

Le but n'est pas de compliquer l'achat. Le but est de savoir qui a engagé la société,
et de pouvoir le prouver quand la facture arrive.

---

## 2. Ce qui existe aujourd'hui

**Côté boutique (TFB-Panel, onglet Bureaux)**
Le bureau porte déjà une société, un numéro de TVA, un payeur
(`billing_mode` = `person` ou `company`), une personne de contact avec téléphone, et
une liste de personnes rattachées. Le panel appelle `/panel/shops/{shop}/offices`.
Il n'y a pas de rôle sur les personnes : elles sont toutes au même niveau.

**Côté webshop**
- `webshop-offices-api.jsx` → `window.WSOffices`, dont `listAllMemberships()` (`GET /offices/me`).
- `webshop-profile-offices.jsx` → l'onglet « Mes bureaux » du compte : une liste en
  lecture seule, nom + boutique + « Rattaché ».
- `webshop-office-membership.jsx` → rejoindre un bureau par son numéro de TVA.
- Dans `webshop-full-bundle.jsx`, `CheckoutWizard` : quand le panier est dans un
  contexte bureau et que `quote.billing.mode === 'company'`, le seul moyen de paiement
  proposé est `company_invoice` (famille `deferred`).
- Le SMS existe déjà : mot de passe oublié passe par SMSAPI, routes
  `POST /auth/password/reset/sms/request` et `/confirm`, avec un `request_token` de
  64 caractères hexadécimaux, un code valable 3 minutes et un compteur de tentatives.
  **On réutilise ce mécanisme tel quel**, on ne construit pas un deuxième système de codes.

Conséquence à retenir : la facturation différée est déjà ouverte à tous les membres
d'un bureau en `billing_mode = company`. Ce qui suit la **restreint**.

---

## 3. Les règles

**R1 — Le rôle.** Une personne rattachée à un bureau a un rôle : `member` ou `manager`
(responsable). Un bureau peut avoir plusieurs responsables. Une personne peut être
responsable de plusieurs bureaux, avec un numéro différent par bureau si elle veut.

**R2 — Qui désigne.** La boutique, dans le panel. Depuis le webshop, un membre peut
*demander* à l'être ; la demande arrive dans le panel et attend une validation.
Un indicateur par bureau, `manager_self_service`, permet d'ouvrir la désignation
sans validation pour les bureaux où la boutique fait confiance (voir §15, D1).

**R3 — Le numéro.** Un responsable d'un bureau en paiement différé doit avoir un
numéro de mobile confirmé par code SMS. Le numéro est porté par le lien
personne ↔ bureau, pas par la fiche client : changer son numéro dans son profil ne
change pas celui qui sert aux commandes, et inversement.

**R4 — Ce qui débloque la facture société.** `company_invoice` n'est proposé que si,
toutes conditions réunies :
- le bureau est en `billing_mode = company` ;
- la personne qui commande est responsable de ce bureau, statut `active` ;
- son numéro de ce bureau est confirmé.

Sinon le moyen de paiement est affiché, désactivé, avec le motif et l'action qui
débloque. Jamais de moyen de paiement proposé puis refusé après coup.

**R5 — La confirmation.** Une commande en `company_invoice` n'est écrite qu'après
vérification du code. Pas de commande en attente, pas de commande à moitié créée :
le code est vérifié dans l'appel qui crée la commande.

**R6 — Le montant est engagé.** Le code est demandé pour un montant. Si le total
change entre la demande du code et la confirmation, le code est refusé et le client
repasse par l'étape paiement avec le nouveau total.

**R7 — Changement de numéro.** Modifier le numéro annule la confirmation : le nouveau
numéro repart à zéro. Tant qu'il n'est pas confirmé, la facture société est bloquée
pour cette personne sur ce bureau.

**R8 — Retrait.** Quand la boutique retire le rôle, ou quand la personne se retire,
le lien reste (elle reste membre, elle garde le catalogue du bureau) mais elle ne
peut plus commander sur la facture de la société.

**R9 — Trace.** Chaque commande sur facture garde le nom du responsable, le numéro
utilisé et l'heure de la confirmation. C'est ce qui permet de répondre à
« qui a commandé ça ? » quand la société conteste une ligne.

**R10 — Les bureaux « chaque personne paie » ne changent pas.** Pas de responsable
obligatoire, pas de numéro obligatoire, pas de SMS.

---

## 4. Les états d'un bureau, vus par la personne connectée

| État | Ce qu'elle voit | Ce qu'elle peut faire |
|---|---|---|
| `person_pays` | « Chaque personne paie » | rien de nouveau |
| `no_manager` | « Personne n'est encore désigné… » | Je commande pour la société |
| `pending` | « La boutique doit encore valider » | Annuler ma demande, Contacter la boutique |
| `manager_unverified` | « Numéro à confirmer » | Confirmer mon numéro |
| `manager_ok` | nom, numéro, « Numéro vérifié » | Changer de numéro, Ne plus commander pour la société |
| `other_manager` | le nom du responsable, numéro masqué | Contacter la boutique |

L'API renvoie l'état calculé, le front ne le recalcule pas.

---

## 5. Les écrans

Tous dans la maquette. Les deux premiers remplacent l'existant, les autres sont neufs.

**Mes bureaux** (`avant-liste.png` → `apres-liste.png`)
La ligne perd « Boutique : … » et « Rattaché », qui ne disent rien d'utile quand on
est déjà rattaché à tout ce qui est listé. Elle gagne le payeur et l'état :
« Facture société · Vous êtes responsable », « Chaque personne paie »,
« Numéro à confirmer » en orange. Un chevron : la ligne ouvre la fiche **en un seul
appui**, sans menu intermédiaire. Le paragraphe d'explication saute.

**La fiche du bureau** (`apres-fiche-vide`, `apres-numero`, `apres-code`,
`apres-fiche-attente`, `apres-fiche-ok`)
Deux vignettes de même largeur en haut, Société et Payeur. En dessous le responsable.
Une action principale par état, jamais deux. Les étapes numéro puis code sont deux
pages, pas deux blocs sur la même page ; à chaque étape le focus va sur le champ à
remplir.

**Le tunnel** (`avant-paiement.png` → `apres-paiement`, `apres-paiement-code`,
`apres-paiement-bloque`)
L'étape Paiement garde sa place. Le texte générique « La commande sera réglée
ultérieurement… » est remplacé par le nom du payeur : « ACME Avocats SRL règle cette
commande. Rien à payer au retrait. » Une ligne rappelle le numéro qui recevra le code.
Le bouton devient « Recevoir le code », puis l'écran de code reprend le total et le
payeur pour qu'on sache ce qu'on confirme.

**Sur ordinateur** (`avant-ordi.png` → `apres-ordi.png`)
Le modal fait 900 px : liste à gauche, fiche à droite, la ligne choisie prend un fond
plein. Pas de drawer sur ordinateur.

**Règles de style** (celles de la maison, à respecter dans le code)
Rectangles à coins arrondis partout, 10 à 16 px ; pas de badge, pas de pastille, pas
de puce, pas de point d'état. Un état = du texte coloré avec une icône. Pas de filet
de couleur sur la tranche des cartes. Vignettes d'une même rangée toutes de la même
taille, réparties sur toute la largeur. Peu de texte.

---

## 6. Modèle de données

Côté TFB-Api. Noms alignés sur le schéma de référence.

**`ws_office_members`** (le lien personne ↔ bureau) — colonnes à ajouter

| Colonne | Type | Rôle |
|---|---|---|
| `role` | `ENUM('member','manager') NOT NULL DEFAULT 'member'` | responsable ou non |
| `manager_status` | `ENUM('none','pending','active','revoked') NOT NULL DEFAULT 'none'` | où en est la désignation |
| `order_phone` | `VARCHAR(30) NULL` | numéro au format E.164, propre à ce bureau |
| `order_phone_verified_at` | `DATETIME NULL` | `NULL` = pas confirmé |
| `manager_requested_at` | `DATETIME NULL` | |
| `manager_approved_at` | `DATETIME NULL` | |
| `manager_approved_by` | `INT NULL` | utilisateur panel qui a validé |

**`ws_offices`** — une colonne

| Colonne | Type | Rôle |
|---|---|---|
| `manager_self_service` | `BOOLEAN NOT NULL DEFAULT 0` | 1 = la demande est validée tout de suite |

**`ws_office_sms_challenges`** — nouvelle table, les codes

| Colonne | Type | Rôle |
|---|---|---|
| `id` | `BIGINT PK` | |
| `request_token_hash` | `CHAR(64)` | sha256 du jeton rendu au client |
| `client_id` | `INT` | |
| `office_id` | `INT` | |
| `purpose` | `ENUM('phone','order')` | confirmer un numéro / confirmer une commande |
| `phone` | `VARCHAR(30)` | destinataire au moment de l'envoi |
| `code_hash` | `CHAR(60)` | bcrypt, jamais le code en clair |
| `amount_gross` | `DECIMAL(10,2) NULL` | pour `order` : le total engagé |
| `idempotency_key` | `VARCHAR(64) NULL` | pour `order` : la clé du tunnel |
| `attempts` | `TINYINT NOT NULL DEFAULT 0` | |
| `expires_at` | `DATETIME` | |
| `consumed_at` | `DATETIME NULL` | |
| `created_at` | `DATETIME` | |
| `request_ip` | `VARCHAR(45)` | pour les quotas |

Index sur `(client_id, created_at)` et sur `request_token_hash`.

**`ws_orders`** — trois colonnes

| Colonne | Type | Rôle |
|---|---|---|
| `office_manager_client_id` | `INT NULL` | qui a engagé la société |
| `sms_confirmed_at` | `DATETIME NULL` | |
| `sms_confirmed_phone` | `VARCHAR(30) NULL` | le numéro, figé |

Le numéro est figé sur la commande : s'il change ensuite, la trace reste juste.

---

## 7. API

### 7.1 Côté client (`Authorization: Bearer`)

**`GET /offices/me`** — enrichi, mêmes bureaux qu'aujourd'hui

```json
{ "offices": [{
  "id": 42,
  "name": "ACME Avocats",
  "shop_name": "Le Sablon",
  "logo_url": null,
  "billing_mode": "company",
  "company": { "name": "ACME Avocats SRL", "tax_number": "BE0412998771" },
  "manager": { "client_id": 90321, "name": "Marie Dubois", "is_me": true,
               "phone": "+32472112233", "phone_verified": true, "status": "active" },
  "my_state": "manager_ok",
  "can_order_on_account": true,
  "blockers": []
}]}
```

`my_state` prend une des six valeurs du §4. `blockers` liste ce qui manque :
`not_manager`, `manager_pending`, `phone_missing`, `phone_unverified`, `no_manager`.
`manager.phone` n'est renvoyé en clair que si `is_me` est vrai ; sinon masqué
(`+32 ••• ••• 33`).

**`POST /offices/{id}/manager/phone/request`**
Corps `{ "phone": "+32472112233", "locale": "fr" }`.
Le numéro est normalisé comme dans `webshop-auth-api.jsx` (`shopPhone`) : `00` → `+`,
indicatif ajouté si absent, zéro initial retiré sauf `+39`.
Réponse `200` : `{ "request_token": "<64 hex>", "expires_in": 180, "resend_after": 60 }`.
`429 OFFICE_SMS_LIMIT`, `503 OFFICE_SMS_UNAVAILABLE`, `403` si la personne n'est pas
membre du bureau.

**`POST /offices/{id}/manager/phone/confirm`**
Corps `{ "request_token", "code" }`.
Réponse `200` : `{ "ok": true, "phone", "phone_verified": true, "my_state": "pending" }`.
`401 OFFICE_SMS_CODE_INVALID`, `410 OFFICE_SMS_CODE_EXPIRED`,
`429 OFFICE_SMS_LIMIT` après 3 essais.

**`POST /offices/{id}/manager`** — demander le rôle
Corps vide. Exige un numéro confirmé, sinon `409 OFFICE_MANAGER_PHONE_REQUIRED`.
Réponse `200` : `{ "my_state": "pending" }`, ou `"manager_ok"` si
`manager_self_service` est à 1.

**`DELETE /offices/{id}/manager`** — annuler sa demande ou se retirer
Réponse `200` : `{ "my_state": "no_manager" }`. Le rattachement au bureau n'est pas touché.

**`POST /orders/sms-challenge`** — le code d'une commande
Corps `{ "shop_id", "office_id", "amount_gross", "idempotency_key" }`.
Réponse `200` : `{ "request_token", "expires_in": 180, "resend_after": 60, "phone_tail": "33" }`.
`409 OFFICE_MANAGER_REQUIRED` si la personne n'est pas responsable actif,
`409 OFFICE_MANAGER_PHONE_UNVERIFIED` si le numéro n'est pas confirmé.

**`POST /orders`** — un bloc en plus quand le paiement est `company_invoice`

```json
"sms_challenge": { "request_token": "<64 hex>", "code": "920417" }
```

Le serveur vérifie dans la même transaction : jeton connu, non consommé, non expiré,
même client, même bureau, même `idempotency_key`, `amount_gross` égal au total
recalculé. Puis il écrit la commande, marque le jeton consommé et remplit
`sms_confirmed_at`, `sms_confirmed_phone`, `office_manager_client_id`.
Le jeton n'est consommé **que** si la commande est écrite : un échec de stock ne brûle
pas le code.
Erreurs : `401 OFFICE_SMS_CODE_INVALID`, `410 OFFICE_SMS_CODE_EXPIRED`,
`409 OFFICE_SMS_CHALLENGE_MISMATCH` (total ou panier changé).

Une commande `company_invoice` sans `sms_challenge` est refusée :
`409 OFFICE_SMS_REQUIRED`. C'est la garantie que la règle ne dépend pas du front.

### 7.2 Côté panel (`/panel/shops/{shop}/offices`)

**`GET /{id}/members`** — ajouter à chaque ligne `role`, `manager_status`,
`order_phone`, `order_phone_verified_at`, `manager_requested_at`.

**`PATCH /{id}/members/{client_id}`** — corps `{ "role", "manager_status" }`.
Valider une demande = `{ "role": "manager", "manager_status": "active" }`.
Refuser = `{ "manager_status": "revoked" }`.

**`PATCH /{id}/editor`** — accepter `manager_self_service` dans l'objet `office`.

---

## 8. Front : les fichiers

| Fichier | Classement | Ce qu'on y fait |
|---|---|---|
| `webshop-offices-api.jsx` | 🔴 logique | ajouter `managerPhoneRequest`, `managerPhoneConfirm`, `requestManager`, `resignManager`. Pas de repli local, pas de faux succès : c'est la règle du fichier. |
| `webshop-orders-api.jsx` | 🔴 logique | faire passer `sms_challenge` dans `place()` |
| `webshop-office-manager.jsx` | nouveau | la fiche bureau et les deux étapes numéro / code |
| `webshop-profile-offices.jsx` | visuel | la ligne (payeur + état + chevron), ouvre la fiche |
| `webshop-full-bundle.jsx` | 🟡 fusion | `CheckoutWizard` : l'état `company_invoice` désactivé avec motif, l'écran code, `handlePay` qui porte le jeton. Garder tout ce que CLAUDE.md liste comme à préserver. |
| `webshop-i18n.jsx` | 🔴 logique | les nouveaux codes d'erreur dans la table de correspondance |
| `public/locales/{fr,nl,en,de}.json` | textes | les nouvelles clés |
| `webshop-office-manager.css` | 🟢 visuel | nouveau, styles de la fiche |

Dans `CheckoutWizard`, trois points précis :
- `paymentMethods` : garder `company_invoice` dans la liste même bloqué, avec
  `disabled: true` et `reason`, au lieu de le retirer. Un moyen absent n'explique rien.
- `step3Valid()` : exiger un jeton confirmé quand le paiement est `company_invoice`.
- `handlePay()` : le quote est déjà rafraîchi avant l'envoi. Si le total a bougé, ne
  pas envoyer le code, afficher `officeAccess.priceChanged` comme aujourd'hui et
  redemander un code.

---

## 9. Les textes

Nouvelles clés, dans les quatre langues.

| Clé | fr | nl | en | de |
|---|---|---|---|---|
| `office.payer.company` | Facture société | Factuur bedrijf | Company invoice | Firmenrechnung |
| `office.payer.person` | Chaque personne paie | Ieder betaalt zelf | Everyone pays their own | Jeder zahlt selbst |
| `office.manager.you` | Vous êtes responsable | U bent verantwoordelijke | You are the authorised person | Sie sind verantwortlich |
| `office.manager.none` | Personne n'est encore désigné pour commander au nom de la société. | Er is nog niemand aangeduid om namens het bedrijf te bestellen. | Nobody has been appointed to order on behalf of the company yet. | Es wurde noch niemand benannt, der im Namen der Firma bestellt. |
| `office.manager.become` | Je commande pour la société | Ik bestel voor het bedrijf | I order for the company | Ich bestelle für die Firma |
| `office.manager.pending` | La boutique doit encore valider | De winkel moet dit nog bevestigen | The shop still has to approve this | Der Laden muss das noch bestätigen |
| `office.manager.cancel` | Annuler ma demande | Mijn aanvraag annuleren | Cancel my request | Meine Anfrage zurückziehen |
| `office.manager.resign` | Ne plus commander pour la société | Niet meer voor het bedrijf bestellen | Stop ordering for the company | Nicht mehr für die Firma bestellen |
| `office.phone.label` | Mobile | Mobiel | Mobile | Mobil |
| `office.phone.toConfirm` | Numéro à confirmer | Nummer te bevestigen | Number to confirm | Nummer bestätigen |
| `office.phone.verified` | Numéro vérifié | Nummer geverifieerd | Number verified | Nummer bestätigt |
| `office.phone.change` | Changer de numéro | Nummer wijzigen | Change number | Nummer ändern |
| `office.phone.why` | Chaque commande sur facture est confirmée par un code envoyé à ce numéro. | Elke bestelling op factuur wordt bevestigd met een code naar dit nummer. | Every invoiced order is confirmed with a code sent to this number. | Jede Bestellung auf Rechnung wird mit einem Code an diese Nummer bestätigt. |
| `office.code.send` | Recevoir le code | Code ontvangen | Get the code | Code erhalten |
| `office.code.title` | Votre code | Uw code | Your code | Ihr Code |
| `office.code.sentTo` | Envoyé au {phone}. | Verzonden naar {phone}. | Sent to {phone}. | Gesendet an {phone}. |
| `office.code.resendIn` | Renvoyer dans {seconds} | Opnieuw over {seconds} | Resend in {seconds} | Erneut in {seconds} |
| `office.code.resend` | Renvoyer le code | Code opnieuw sturen | Resend the code | Code erneut senden |
| `office.code.confirm` | Confirmer | Bevestigen | Confirm | Bestätigen |
| `office.order.payer` | {company} règle cette commande. Rien à payer au retrait. | {company} betaalt deze bestelling. Niets te betalen bij afhaling. | {company} pays for this order. Nothing to pay on collection. | {company} bezahlt diese Bestellung. Bei Abholung nichts zu zahlen. |
| `office.order.smsNote` | Confirmation par code au {phone}. | Bevestiging met code naar {phone}. | Confirmation by code to {phone}. | Bestätigung per Code an {phone}. |
| `office.order.confirmTitle` | Confirmer la commande | Bestelling bevestigen | Confirm the order | Bestellung bestätigen |
| `office.blocked.phone` | Numéro de mobile à confirmer | Mobiel nummer te bevestigen | Mobile number to confirm | Mobilnummer bestätigen |
| `office.blocked.notManager` | Seule la personne responsable peut commander sur la facture de la société. | Alleen de verantwoordelijke kan op de factuur van het bedrijf bestellen. | Only the authorised person can order on the company invoice. | Nur die verantwortliche Person kann auf Firmenrechnung bestellen. |
| `office.blocked.contact` | Contacter la boutique | Contact opnemen met de winkel | Contact the shop | Den Laden kontaktieren |

Codes d'erreur à brancher dans la table de `webshop-i18n.jsx` :

| Code serveur | Clé | fr |
|---|---|---|
| `OFFICE_SMS_CODE_INVALID` | `office.err.code` | Code incorrect. Vérifiez-le ou demandez-en un nouveau. |
| `OFFICE_SMS_CODE_EXPIRED` | `office.err.expired` | Ce code a expiré. Demandez-en un nouveau. |
| `OFFICE_SMS_LIMIT` | `office.err.limit` | Trop de tentatives. Patientez 15 minutes puis réessayez. |
| `OFFICE_SMS_UNAVAILABLE` | `office.err.sms` | Le service SMS est momentanément indisponible. Réessayez plus tard ou contactez la boutique. |
| `OFFICE_SMS_CHALLENGE_MISMATCH` | `officeAccess.priceChanged` | *(clé existante)* |
| `OFFICE_MANAGER_PHONE_REQUIRED` | `office.err.phoneFirst` | Confirmez d'abord votre numéro de mobile. |
| `OFFICE_MANAGER_REQUIRED` | `office.blocked.notManager` | *(voir plus haut)* |
| `OFFICE_SMS_REQUIRED` | `office.err.smsRequired` | Cette commande doit être confirmée par code. Recommencez l'étape paiement. |

Les trois formulations de la limite reprennent mot pour mot celles de `smsReset.*`,
pour que le client lise la même phrase quel que soit l'écran.

---

## 10. Sécurité et abus

- Code à 6 chiffres, tiré au hasard côté serveur, stocké en bcrypt, jamais en clair,
  jamais dans les journaux, jamais renvoyé par l'API.
- Valable 3 minutes, comme la réinitialisation de mot de passe.
- 3 essais par code, puis le jeton est mort.
- Renvoi possible après 60 secondes.
- 5 envois par heure et par client, 20 par heure et par IP. Au-delà, `OFFICE_SMS_LIMIT`.
- Le jeton rendu au client est aléatoire sur 32 octets ; seul son sha256 est stocké.
- Toutes les routes exigent le Bearer. `credentials: 'include'` ne transporte rien ici,
  le commentaire en tête de `webshop-offices-api.jsx` le rappelle déjà.
- Le serveur refuse `company_invoice` sans jeton valide. La règle ne s'appuie jamais
  sur l'état du front.
- Un jeton `order` est lié à un `idempotency_key` : deux clics sur « Confirmer »
  donnent la même commande, pas deux.
- Les codes consommés ou expirés sont purgés après 30 jours.

---

## 11. Données personnelles

Le numéro sert à une seule chose : confirmer que la personne qui engage la société
est bien elle. Pas de marketing, pas de partage.

À ajouter dans `docs/privacy-*` : la finalité, la base légale (exécution du contrat),
le destinataire (SMSAPI, sous-traitant déjà en place pour le mot de passe oublié),
la durée (le numéro tant que le lien responsable existe, le code 3 minutes, la trace
sur la commande selon la durée légale des pièces comptables).

Un membre qui n'est pas responsable ne voit jamais le numéro complet du responsable,
seulement son nom et les deux derniers chiffres.

---

## 12. Côté panel

Onglet Bureaux › Personnes :
- une colonne Rôle, avec Responsable / Membre ;
- l'état du numéro à côté du nom, « vérifié » ou « à confirmer » ;
- les demandes en attente remontent en haut de la liste, avec Valider / Refuser ;
- dans Conditions, la case « Les personnes peuvent se désigner elles-mêmes »
  (`manager_self_service`), décochée par défaut.

Un bureau en `billing_mode = company` sans aucun responsable actif doit être signalé
dans la liste des bureaux : personne ne peut y commander sur facture, et la boutique
doit le savoir avant que le client appelle.

Clés de traduction à ajouter dans `public/resources/lang/page/{fr,nl,en,it,pl}/offices.json`.

---

## 13. Tests

**Unitaires** (`node --test tests/*.test.mjs`)
- `tests/office-manager-state.test.mjs` : les six états du §4 à partir d'une réponse
  `/offices/me`, et le calcul de `can_order_on_account`.
- `tests/office-sms-challenge.test.mjs` : `place()` porte bien `sms_challenge` ; un
  paiement `company_invoice` sans jeton n'est pas envoyé.

**Navigateur** (Playwright, `.cjs`, comme `tests/ui-*.cjs`)
- `tests/ui-office-manager.cjs` : liste → fiche en un appui → numéro → code → fiche
  confirmée ; focus sur le champ à chaque étape ; aucune forme ronde dans la fiche.
- `tests/ui-office-order-sms.cjs` : tunnel bloqué sans numéro, tunnel complet avec
  code, code faux, code expiré, total modifié entre le code et la confirmation.

**À la main, avec la boutique**
1. Bureau en `company`, membre non responsable → `company_invoice` désactivé, motif lisible.
2. Demande de rôle → le panel la voit → validation → la fiche passe à « Numéro vérifié ».
3. Commande complète avec code → la commande porte le responsable, le numéro et l'heure.
4. SMSAPI coupé → message `OFFICE_SMS_UNAVAILABLE`, pas de commande créée.
5. Retrait du rôle depuis le panel pendant que le client est dans le tunnel → le
   paiement est refusé proprement au moment de confirmer.

---

## 14. Mise en production

Dans cet ordre, chaque étape étant sans effet visible tant que la suivante n'est pas là :

1. TFB-Api : migrations, routes, codes d'erreur. Rien ne change pour le webshop
   tant que `manager_status` vaut `none` partout.
2. Panel : la colonne Rôle et la validation des demandes. La boutique peut alors
   désigner les responsables des bureaux déjà en paiement différé.
3. Webshop : la fiche et le tunnel.

**Reprise des bureaux existants.** Aujourd'hui tout le monde peut commander sur
facture. Si le webshop part avant que les responsables soient désignés, ces bureaux
se bloquent d'un coup. Deux options : reprendre la personne de contact du bureau
(`contact_person` + son téléphone) comme premier responsable, avec un numéro à
confirmer au premier achat — c'est ce que je recommande ; ou laisser une période
pendant laquelle un bureau sans responsable garde l'ancien comportement, avec une
date de fin décidée à l'avance. Une reprise automatique sans confirmation du numéro
n'est pas acceptable : le numéro de la fiche bureau n'a jamais été vérifié.

---

## 15. À trancher

**D1 — La boutique valide, ou pas ?** Je propose que oui par défaut, avec
`manager_self_service` pour ouvrir au cas par cas. Si on laisse chacun se désigner
librement, la restriction ne protège plus de grand-chose : elle prouve seulement que
la personne possède le téléphone qu'elle a saisi.

**D2 — Un responsable ou plusieurs ?** Le modèle en accepte plusieurs. Dans la
maquette la fiche n'en montre qu'un. À confirmer : un gros bureau a souvent deux ou
trois personnes qui commandent.

**D3 — Le SMS sur chaque commande, ou seulement au-dessus d'un montant ?**
La demande dit « chaque commande ». Un seuil par bureau (`sms_threshold`) éviterait
un code pour trois cafés. Facile à ajouter plus tard, c'est la même mécanique.

**D4 — Que faire quand c'est bloqué ?** La maquette propose « Contacter la boutique ».
Payer soi-même n'est volontairement pas proposé : le panier est au prix du catalogue
du bureau, avec ses remises, et un achat privé à ce prix-là n'a pas de sens.

**D5 — Le responsable absent.** Si le responsable est en vacances, personne ne commande.
Soit on accepte (c'est le principe), soit on autorise plusieurs responsables (D2),
soit la boutique peut passer la commande elle-même depuis le panel.
